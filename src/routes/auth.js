import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { createOctokit } from '../services/github.js';
import db from '../db/schema.js';

const router = Router();

const JWT_SECRET = process.env.SESSION_SECRET || 'dev-secret-change-in-production';

// GitHub OAuth config
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID;
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET;
const CALLBACK_URL = process.env.GITHUB_CALLBACK_URL || 'http://localhost:3000/auth/github/callback';

// Redirect to GitHub OAuth
router.get('/github', (req, res) => {
  const url = `https://github.com/login/oauth/authorize?client_id=${GITHUB_CLIENT_ID}&redirect_uri=${CALLBACK_URL}&scope=repo,user`;
  res.redirect(url);
});

// GitHub OAuth callback
router.get('/github/callback', async (req, res) => {
  const { code } = req.query;
  if (!code) return res.status(400).send('Missing authorization code');

  try {
    // Exchange code for token
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({
        client_id: GITHUB_CLIENT_ID,
        client_secret: GITHUB_CLIENT_SECRET,
        code,
      }),
    });
    const { access_token } = await tokenResponse.json();
    if (!access_token) return res.status(400).send('Failed to get access token');

    // Get user info
    const octokit = createOctokit(access_token);
    const { data: githubUser } = await octokit.rest.users.getAuthenticated();

    // Upsert user
    const existing = db.prepare('SELECT id FROM users WHERE github_id = ?').get(githubUser.id);
    if (existing) {
      db.prepare('UPDATE users SET login = ?, name = ?, avatar_url = ?, email = ?, github_token = ?, updated_at = datetime(\'now\') WHERE github_id = ?')
        .run(githubUser.login, githubUser.name, githubUser.avatar_url, githubUser.email, access_token, githubUser.id);
    } else {
      db.prepare('INSERT INTO users (github_id, login, name, avatar_url, email, github_token) VALUES (?, ?, ?, ?, ?, ?)')
        .run(githubUser.id, githubUser.login, githubUser.name, githubUser.avatar_url, githubUser.email, access_token);
    }

    // Create subscription if not exists
    const user = db.prepare('SELECT id FROM users WHERE github_id = ?').get(githubUser.id);
    const sub = db.prepare('SELECT id FROM subscriptions WHERE user_id = ?').get(user.id);
    if (!sub) {
      db.prepare('INSERT INTO subscriptions (user_id, plan, repo_limit) VALUES (?, \'free\', 1)').run(user.id);
    }

    // Generate JWT
    const token = jwt.sign({ userId: user.id, githubLogin: githubUser.login }, JWT_SECRET, { expiresIn: '7d' });

    // Set cookie and redirect
    res.cookie('token', token, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 });
    res.redirect('/dashboard');
  } catch (error) {
    console.error('Auth error:', error);
    res.status(500).send('Authentication failed');
  }
});

// Logout
router.get('/logout', (req, res) => {
  res.clearCookie('token');
  res.redirect('/');
});

export default router;