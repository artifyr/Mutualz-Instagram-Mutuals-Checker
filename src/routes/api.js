const express = require('express');
const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');
const instagramClient = require('../services/instagramClient');

const router = express.Router();
const EXCLUDED_FILE = path.resolve(__dirname, '..', '..', 'excluded.txt');

function formatApiError(error) {
    const msg = error?.message || '';

    if (msg.includes('session')) {
        return 'Authentication error: Instagram session ID is missing or expired. Please update INSTAGRAM_SESSION_ID in your .env file.';
    }
    if (msg.includes('Account is private')) {
        return `${msg} — only public accounts or private accounts you follow can be checked.`;
    }
    if (msg.includes('Could not find user')) {
        return 'Username not found or not accessible. Please verify the spelling and account visibility.';
    }
    if (msg.includes('Rate limit') || msg.includes('429')) {
        return 'Instagram is rate limiting requests. Please wait a few minutes and try again.';
    }
    if (msg.includes('network') || msg.includes('Failed to fetch')) {
        return 'Network error. Please check your internet connection and try again.';
    }

    return msg || 'An unexpected error occurred.';
}

router.post('/mutual-followers', async (req, res) => {
    try {
        const { usernames, mode = 'mutual_followers', sessionId = null } = req.body || {};

        if (!Array.isArray(usernames) || usernames.length < 2) {
            return res.status(400).json({ error: 'Please provide at least 2 usernames' });
        }

        const cleaned = usernames
            .map(u => (typeof u === 'string' ? u.trim().replace(/^@/, '') : ''))
            .filter(Boolean);

        if (cleaned.length !== usernames.length) {
            return res.status(400).json({ error: 'All usernames must be non-empty strings' });
        }

        let mutualFollowers;
        if (mode === 'following_overlap') {
            mutualFollowers = await instagramClient.getFollowingOverlap(cleaned[0], cleaned[1], null, sessionId);
        } else if (mode === 'mutual_following') {
            mutualFollowers = await instagramClient.getMutualFollowing(cleaned.slice(0, 3), null, sessionId);
        } else {
            mutualFollowers = await instagramClient.getMutualFollowers(cleaned.slice(0, 2), null, sessionId);
        }

        return res.json({
            success: true,
            usernames: cleaned,
            mutualFollowers,
            count: mutualFollowers.length,
        });
    } catch (error) {
        console.error('Error fetching mutual followers:', error);
        return res.status(500).json({ error: formatApiError(error) });
    }
});

router.get('/mutual-followers/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event, payload) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
        const raw = typeof req.query.usernames === 'string' ? req.query.usernames.split(',') : [];
        const mode = typeof req.query.mode === 'string' ? req.query.mode : 'mutual_followers';
        const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId.trim()
            ? req.query.sessionId.trim()
            : null;
        const cleaned = raw.map(u => u.trim().replace(/^@/, '')).filter(Boolean);

        if (cleaned.length < 2) {
            sendEvent('scan_error', { error: 'Please provide at least 2 usernames' });
            return res.end();
        }

        const onProgress = (info) => sendEvent('progress', info);

        let mutualFollowers;
        if (mode === 'following_overlap') {
            mutualFollowers = await instagramClient.getFollowingOverlap(cleaned[0], cleaned[1], onProgress, sessionId);
        } else if (mode === 'mutual_following') {
            mutualFollowers = await instagramClient.getMutualFollowing(cleaned.slice(0, 3), onProgress, sessionId);
        } else {
            mutualFollowers = await instagramClient.getMutualFollowers(cleaned.slice(0, 2), onProgress, sessionId);
        }

        sendEvent('result', {
            success: true,
            usernames: cleaned,
            mutualFollowers,
            count: mutualFollowers.length,
        });
        return res.end();
    } catch (error) {
        console.error('Error streaming mutual followers:', error);
        sendEvent('scan_error', { error: formatApiError(error) });
        return res.end();
    }
});

router.get('/session-status', (req, res) => {
    const sid = (process.env.INSTAGRAM_SESSION_ID || '').trim();
    const configured = Boolean(sid) && sid !== 'your_instagram_session_id_here';
    return res.json({ configured });
});

router.post('/cache/clear', (req, res) => {
    instagramClient.clearCache();
    return res.json({ success: true });
});

router.get('/excluded', (req, res) => {
    try {
        if (!fs.existsSync(EXCLUDED_FILE)) {
            return res.json({ usernames: [] });
        }
        const raw = fs.readFileSync(EXCLUDED_FILE, 'utf8');
        const usernames = raw
            .split(/\r?\n/)
            .map(line => line.trim().replace(/^@/, '').toLowerCase())
            .filter(Boolean);
        return res.json({ usernames: Array.from(new Set(usernames)) });
    } catch (error) {
        return res.status(500).json({ error: 'Failed to read excluded.txt' });
    }
});

router.post('/excluded', (req, res) => {
    try {
        const list = Array.isArray(req.body?.usernames) ? req.body.usernames : [];
        const cleaned = Array.from(new Set(
            list.map(u => String(u).trim().replace(/^@/, '').toLowerCase()).filter(Boolean)
        ));
        fs.writeFileSync(EXCLUDED_FILE, cleaned.join('\n') + (cleaned.length ? '\n' : ''), 'utf8');
        return res.json({ success: true, usernames: cleaned });
    } catch (error) {
        return res.status(500).json({ error: 'Failed to write excluded.txt' });
    }
});

router.get('/avatar', async (req, res) => {
    try {
        const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
        if (!rawUrl.startsWith('https://')) {
            return res.status(400).end();
        }
        const parsed = new URL(rawUrl);
        if (!parsed.hostname.endsWith('cdninstagram.com') && !parsed.hostname.endsWith('fbcdn.net')) {
            return res.status(403).end();
        }
        const imgRes = await fetch(rawUrl);
        if (!imgRes.ok) return res.status(imgRes.status).end();
        res.setHeader('Content-Type', imgRes.headers.get('content-type') || 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        const buf = await imgRes.buffer();
        return res.send(buf);
    } catch {
        return res.status(404).end();
    }
});

router.get('/profile/:username', async (req, res) => {
    try {
        const username = (req.params.username || '').trim().replace(/^@/, '');
        if (!username) {
            return res.status(400).json({ error: 'Username is required' });
        }

        const profile = await instagramClient.getProfileInfo(username);
        return res.json({ success: true, profile });
    } catch (error) {
        console.error('Error fetching profile:', error);
        return res.status(500).json({ error: formatApiError(error) });
    }
});

module.exports = router;
