const path = require('path');
const express = require('express');
const session = require('express-session');

const homeRoutes = require('./routes/homeRoutes');
const apiRoutes = require('./routes/apiRoutes');

function createApp(sessionSecret) {
    const app = express();

    app.set('views', path.join(__dirname, 'views'));
    app.set('view engine', 'ejs');

    app.use(express.static(path.join(__dirname, 'public')));
    app.use(express.urlencoded({ extended: true }));
    app.use(express.json());

    app.use(session({
        secret: sessionSecret || 'local-dev-secret',
        resave: false,
        saveUninitialized: false,
        cookie: { secure: 'auto' },
    }));

    app.use(homeRoutes);
    app.use(apiRoutes);

    return app;
}

module.exports = { createApp };
