const fetch = require('node-fetch');

const IG_API_BASE = 'https://i.instagram.com/api/v1';
const CACHE_TTL_MS = 10 * 60 * 1000;
const IG_APP_ID = '936619743392459';
const MOBILE_UA = 'Instagram 76.0.0.15.395 Android (24/7.0; 380dpi; 1080x1920; OnePlus; ONEPLUS A3010; OnePlus3T; qcom; en_US; 138226743)';
const WEB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

class InstagramClient {
    constructor() {
        this.cache = new Map();

        if (!process.env.INSTAGRAM_SESSION_ID) {
            console.warn('WARNING: INSTAGRAM_SESSION_ID is not set in .env');
        }
    }

    getMobileHeaders(sessionId) {
        const sid = (sessionId || process.env.INSTAGRAM_SESSION_ID || '').trim();
        return {
            'User-Agent': MOBILE_UA,
            'Accept': '*/*',
            'Accept-Language': 'en-US',
            'X-IG-App-ID': IG_APP_ID,
            'Cookie': `sessionid=${sid};`,
        };
    }

    getWebHeaders(username, sessionId) {
        const sid = (sessionId || process.env.INSTAGRAM_SESSION_ID || '').trim();
        return {
            'User-Agent': WEB_UA,
            'Accept': '*/*',
            'Accept-Language': 'en-US,en;q=0.9',
            'X-IG-App-ID': IG_APP_ID,
            'Referer': `https://www.instagram.com/${encodeURIComponent(username)}/`,
            'Cookie': `sessionid=${sid};`,
        };
    }

    async fetchUserInfo(username, preferWeb = false, sessionId = null) {
        const normalized = username.trim().replace(/^@/, '').toLowerCase();

        const tryMobileSearch = async () => {
            const url = `${IG_API_BASE}/fbsearch/topsearch_flat/?query=${encodeURIComponent(normalized)}`;
            const response = await fetch(url, { headers: this.getMobileHeaders(sessionId) });
            if (response.status === 401) {
                throw new Error('Invalid or expired session ID. Please update INSTAGRAM_SESSION_ID in .env');
            }
            if (!response.ok) return { status: response.status, user: null };
            const data = await response.json();
            const match = (data.list || [])
                .map(item => item.user)
                .find(u => u && u.username && u.username.toLowerCase() === normalized);
            return { status: response.status, user: match || null };
        };

        const tryWebProfile = async () => {
            const url = `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(normalized)}`;
            const response = await fetch(url, { headers: this.getWebHeaders(normalized, sessionId) });
            if (response.status === 404) return { status: 404, user: null };
            if (response.status === 401) {
                throw new Error('Invalid or expired session ID. Please update INSTAGRAM_SESSION_ID in .env');
            }
            if (!response.ok) return { status: response.status, user: null };
            const data = await response.json();
            return { status: 200, user: data?.data?.user || null };
        };

        try {
            const primary = preferWeb ? tryWebProfile : tryMobileSearch;
            const secondary = preferWeb ? tryMobileSearch : tryWebProfile;

            const first = await primary();
            if (first.user) return first.user;

            const second = await secondary();
            if (second.user) return second.user;

            if (first.status === 429 && second.status === 429) {
                throw new Error('Instagram returned status 429');
            }
            return null;
        } catch (error) {
            if (error.message.includes('session') || error.message.includes('429')) throw error;
            throw new Error(`Failed to fetch user info for ${username}: ${error.message}`);
        }
    }

    async fetchConnectionList(userId, username, type = 'followers', limit = 10000, onProgress = null, sessionId = null) {
        const results = [];
        let maxId = null;
        let hasMore = true;

        while (hasMore && results.length < limit) {
            try {
                const params = new URLSearchParams({ count: '50' });
                if (maxId) params.set('max_id', maxId);

                const url = `${IG_API_BASE}/friendships/${userId}/${type}/?${params}`;
                const response = await fetch(url, { headers: this.getMobileHeaders(sessionId) });

                if (response.status === 401) {
                    throw new Error('Invalid or expired session ID. Please update INSTAGRAM_SESSION_ID in .env');
                }
                if (!response.ok) {
                    console.warn(`${type} request failed with status ${response.status} for ${username}`);
                    break;
                }

                const data = await response.json();
                const users = data.users || [];

                for (const user of users) {
                    if (user.username) {
                        results.push({
                            username: user.username,
                            id: user.pk,
                            full_name: user.full_name || '',
                            profile_pic_url: user.profile_pic_url || '',
                            is_verified: Boolean(user.is_verified),
                            is_private: Boolean(user.is_private),
                        });
                    }
                }

                hasMore = Boolean(data.next_max_id) && users.length > 0;
                maxId = data.next_max_id || null;

                onProgress?.({ username, type, fetched: results.length });

                await this.delay(1500);
            } catch (error) {
                if (error.message.includes('session')) throw error;
                console.warn(`Failed during ${type} pagination for ${username}: ${error.message}`);
                break;
            }
        }

        return results;
    }

    async getConnections(username, type = 'followers', limit = 10000, onProgress = null, sessionId = null) {
        const cacheKey = `${type}_${username.toLowerCase()}`;
        const cachedEntry = this.cache.get(cacheKey);
        if (cachedEntry && Date.now() < cachedEntry.expiresAt) {
            onProgress?.({ username, type, fetched: cachedEntry.data.length, cached: true });
            return cachedEntry.data;
        }
        if (cachedEntry) {
            this.cache.delete(cacheKey);
        }

        const user = await this.fetchUserInfo(username, false, sessionId);
        if (!user) {
            throw new Error(`Could not find user: ${username}`);
        }

        const isFollowing = user.followed_by_viewer || user.friendship_status?.following;
        if (user.is_private && !isFollowing) {
            throw new Error(`Account is private: ${username} — you must follow this account to view its ${type}`);
        }

        onProgress?.({ username, type, fetched: 0 });
        const list = await this.fetchConnectionList(user.pk || user.id, username, type, limit, onProgress, sessionId);
        this.cache.set(cacheKey, { data: list, expiresAt: Date.now() + CACHE_TTL_MS });
        return list;
    }

    getFollowers(username, limit = 10000, onProgress = null, sessionId = null) {
        return this.getConnections(username, 'followers', limit, onProgress, sessionId);
    }

    getFollowing(username, limit = 10000, onProgress = null, sessionId = null) {
        return this.getConnections(username, 'following', limit, onProgress, sessionId);
    }

    async getProfileInfo(username) {
        const user = await this.fetchUserInfo(username, true);
        if (!user) {
            throw new Error(`Could not find user: ${username}`);
        }

        return {
            username: user.username,
            full_name: user.full_name || '',
            biography: user.biography || '',
            followers_count: user.edge_followed_by?.count ?? user.follower_count ?? 0,
            following_count: user.edge_follow?.count ?? user.following_count ?? 0,
            is_private: user.is_private || false,
            is_verified: user.is_verified || false,
            profile_pic_url: user.profile_pic_url_hd || user.profile_pic_url || '',
            posts_count: user.edge_owner_to_timeline_media?.count ?? user.media_count ?? 0,
        };
    }

    async getMutualFollowers(usernames, onProgress = null, sessionId = null) {
        if (!usernames || usernames.length < 2) {
            throw new Error('Please provide at least 2 usernames');
        }

        const lists = [];
        for (const username of usernames) {
            lists.push(await this.getFollowers(username, 10000, onProgress, sessionId));
        }

        return this.findIntersection(lists);
    }

    async getMutualFollowing(usernames, onProgress = null, sessionId = null) {
        if (!usernames || usernames.length < 2) {
            throw new Error('Please provide at least 2 usernames');
        }

        const lists = [];
        for (const username of usernames) {
            lists.push(await this.getFollowing(username, 10000, onProgress, sessionId));
        }

        return this.findIntersection(lists);
    }

    async getFollowingOverlap(sourceUsername, targetUsername, onProgress = null, sessionId = null) {
        const sourceFollowing = await this.getFollowing(sourceUsername, 10000, onProgress, sessionId);
        const targetFollowers = await this.getFollowers(targetUsername, 10000, onProgress, sessionId);
        return this.findIntersection([sourceFollowing, targetFollowers]);
    }

    findIntersection(arrays) {
        if (arrays.length === 0) return [];
        if (arrays.length === 1) return arrays[0];

        const sets = arrays.map(list => new Set(list.map(u => u.username)));
        return arrays[0].filter(user => sets.slice(1).every(set => set.has(user.username)));
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    clearCache() {
        this.cache.clear();
    }
}

module.exports = new InstagramClient();
