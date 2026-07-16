# ChangelogGen

AI-powered changelog generator that watches your GitHub repos and produces beautiful, audience-aware release notes.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Set up environment
cp .env.example .env
# Edit .env with your GitHub OAuth App credentials and OpenAI API key

# 3. Start the server
npm start
```

## Setup GitHub OAuth

1. Go to https://github.com/settings/developers → New OAuth App
2. Set callback URL to `http://localhost:3000/auth/github/callback`
3. Copy `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` into `.env`

## Setup OpenAI

1. Go to https://platform.openai.com/api-keys
2. Create a key and add it to `.env` as `OPENAI_API_KEY`

## Pricing

| Plan | Price | Repos | Releases |
|------|-------|-------|----------|
| Free | $0 | 1 | 50/year |
| Pro | $29/mo | 5 | Unlimited |
| Business | $99/mo | Unlimited | Unlimited |

## Tech Stack

- **Backend:** Express.js (Node.js)
- **Database:** SQLite (better-sqlite3)
- **AI:** OpenAI GPT-4o-mini
- **Auth:** GitHub OAuth
- **Views:** EJS + Tailwind CSS