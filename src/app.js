const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const path = require('path');

const pageRoutes = require('./routes/pages');
const apiRoutes = require('./routes/api');

function createApp(sessionSecret) {
    const app = express();
    const rootDir = path.resolve(__dirname, '..');

    app.set('views', path.join(rootDir, 'views'));
    app.set('view engine', 'ejs');

    app.use(express.static(path.join(rootDir, 'public')));
    app.use(express.urlencoded({ extended: true }));
    app.use(express.json());

    app.use(session({
        secret: sessionSecret || crypto.randomBytes(32).toString('hex'),
        resave: false,
        saveUninitialized: false,
        cookie: { secure: 'auto' },
    }));

    app.use('/', pageRoutes);
    app.use('/api', apiRoutes);

    return app;
}

module.exports = { createApp };
