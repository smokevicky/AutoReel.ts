# 🚀 AutoReel.ts

> **Scalable, Multi-Channel Autonomous YouTube Shorts AI Growth Engine (plus Remotion Instagram Reels Pipeline)**  
> 100% cloud-automated on a **$0/month free stack** (Oracle Always Free VM + Gemini Video AI + Groq + GLM-4.7-Flash + YouTube Data/Analytics API + Meta WhatsApp Cloud API).

---

## 📖 Table of Contents
1. [What AutoReel.ts Does](#-what-autoreelts-does)
2. [System Architecture](#-system-architecture)
3. [Repository Structure](#-repository-structure)
4. [100% Free Setup Guide](#-100-free-setup-guide)
5. [Scalable Multi-Channel & Multi-Folder Guide](#-scalable-multi-channel--multi-folder-guide)
6. [Available NPM Scripts & CLI Flags](#-available-npm-scripts--cli-flags)
7. [Production Deployment on Oracle Cloud (Cron)](#-production-deployment-on-oracle-cloud-cron)
8. [Viral Shorts Playbook: Built-In Tips, Tricks & Rules](#-viral-shorts-playbook-built-in-tips-tricks--rules)
9. [Troubleshooting & Common Gotchas](#-troubleshooting--common-gotchas)

---

## 🎯 What AutoReel.ts Does

AutoReel.ts contains two engines:

1. **Multi-Channel YouTube Shorts AI Agent (`scripts/youtube/`) — *Primary Cloud Engine***
   * Manages **multiple YouTube channels**, each mapped 1-to-1 to its own **source video folder**, **target YouTube channel**, **posting schedule**, **micro-niche**, and **isolated analytics state** via [`channels.json`](channels.json).
   * Watches each `.mp4` with **Gemini Video AI** (identifying exact characters/actions), pulls live daily trends + channel history, strips source metadata (`-map_metadata -1`) for a fresh file hash, uploads directly as **`public`**, posts a debate-bait first comment, archives posted clips to `posted/`, and alerts your **WhatsApp**.
   * Runs a **24×7 AI Growth Auditor** that computes your 20-Short median baseline, detects **3x+ viral hits**, automatically locks the next **5 uploads** onto winning themes, auto-replies to viewer comments, rewrites underperforming `< 500`-view titles after 48 hours, and sends a daily WhatsApp Growth Audit.

2. **Remotion Instagram Meme Engine (`scripts/1-*`, `2-*`, `3-*`, `src/`) — *Optional / Legacy***
   * Scrapes daily Reddit trends (`r/me_irl`, `r/IndianTeenagers`), renders 9:16 vertical videos in Remotion V4 (`src/components/DynamicReel.tsx`), and publishes to Instagram Reels via the Meta Graph API.

---

## 🧠 System Architecture

```text
[ channels.json ] (Channel Registry: Source Folder <-> Target YouTube Channel <-> Schedule)
        │
        ▼
[ 3-Tier Resilient Video Picker ] (scripts/youtube/video-picker.ts)
   ├── Tier 1: Active 3x+ Viral Streak Match (in logs/channels/<id>/video-catalog.json)
   ├── Tier 2: Micro-Niche Coherence Match (e.g. Marvel / DC / Superhero keywords)
   └── Tier 3: Guaranteed Random Unposted .mp4 Fallback (never fails if >=1 .mp4 exists)
        │
        ▼
[ AI Brain + Live Context ] (gemini-analyzer.ts + trend-fetcher.ts)
   ├── Watches raw .mp4 via Gemini File API (gemini-3.5-flash -> 2.5-flash -> flash-latest -> 2.5-flash-lite)
   ├── Fetches Google Trends (IN/US) + Reddit pop-culture buzz + YouTube Analytics/RSS
   └── Guaranteed Catalog + Groq (openai/gpt-oss-120b) + Static Fallback (upload NEVER aborts)
        │
        ▼
[ Clean Hash & Metadata Stripper ] (scripts/youtube/video-enhancer.ts)
   └── ffmpeg -map_metadata -1 -c:v libx264 -crf 18 -c:a copy (fresh hash, 1.0x original speed/audio)
        │
        ▼
[ YouTube Uploader & Debate Comment ] (scripts/youtube/youtube-client.ts)
   ├── Uploads PUBLIC directly at scheduled IST time (3x automatic retries)
   ├── Posts debate-bait first comment via commentThreads.insert
   └── Moves original .mp4 to <videoDir>/posted/
        │
        ▼
[ Meta WhatsApp Cloud API ] (scripts/youtube/whatsapp-notifier.ts)
   └── Sends upload alert (yt_upload_alert template -> 24h text -> hello_world fallback)

───────────────────────────────────────────────────────────────────────────────
24×7 Autonomous Background Loops (Per Channel, Isolated in logs/channels/<id>/)
  • Every 4h   (ai-growth-auditor.ts): 20-Short median, 3x-hit streak lock, comment replies, 10 AM brief
  • Daily 12PM (optimize-titles.ts):   Rewrites titles on 48h+ Shorts with < 500 views
  • Daily 2AM  (catalog-videos.ts):    Pre-indexes 5 clips/night on isolated quota models
```

---

## 📁 Repository Structure

```text
AutoReel.ts/
├── channels.json                     # Central multi-channel & source-folder registry
├── schedule.json                     # Default IST posting slots reference
├── PRIVACY.md                        # Privacy policy used for Google Cloud OAuth Branding
├── package.json                      # NPM scripts (yt:auto, yt:audit, yt:optimize, yt:catalog, yt:auth)
├── .env.example                      # Environment variable template
├── logs/
│   ├── yt-auto.log                   # Uploader cron log
│   ├── yt-audit.log                  # 4h growth auditor cron log
│   ├── yt-optimize.log               # 48h title optimizer cron log
│   ├── yt-catalog.log                # Nightly video cataloger cron log
│   └── channels/<channel-id>/        # Isolated per-channel JSON state
│       ├── video-catalog.json        # Indexed characters, themeKeywords & summaries
│       ├── viral-streak-state.json   # 20-Short median, activeStreak & notified hits
│       ├── growth-audit-state.json   # Replied comment IDs & daily briefing date
│       └── optimized-videos.json     # Video IDs already rewritten after 48h
└── scripts/
    ├── youtube/
    │   ├── channels-config.ts        # Reads channels.json, resolves --channel / --all & OAuth keys
    │   ├── run-yt-agent.ts           # Main upload orchestrator (never-abort fallbacks)
    │   ├── video-picker.ts           # 3-tier picker (Streak -> Micro-Niche -> Random) + posted/ archiver
    │   ├── gemini-analyzer.ts        # Gemini Video AI + Search-First SEO + fast 429/404 failover
    │   ├── trend-fetcher.ts          # Google Trends RSS (IN/US) + Reddit pop-culture buzz
    │   ├── video-enhancer.ts         # ffmpeg metadata strip & fresh hash (crf 18, audio copy)
    │   ├── youtube-client.ts         # OAuth2, RSS/Analytics context, 3x upload retry & auto-comment
    │   ├── whatsapp-notifier.ts      # Meta WhatsApp Cloud API notifier (template -> text -> hello_world)
    │   ├── ai-growth-auditor.ts      # 24×7 auditor, 3x-hit detector, auto-replies & 10 AM brief
    │   ├── optimize-titles.ts        # 48h underperformer (< 500 views) title rewriter
    │   ├── catalog-videos.ts         # Low-quota keyframe pre-indexer for streak matching
    │   ├── schedule-helper.ts        # IST day-of-week slot resolver
    │   ├── viral-streak.ts           # Median math & per-channel streak/catalog storage
    │   ├── auth-helper.ts            # One-time OAuth2 refresh token generator (--channel=<id>)
    │   └── filter-niche-batch.ts     # Optional one-off batch classifier
    ├── 1-fetch-trends.ts             # Legacy Reddit trend scraper (Instagram pipeline)
    ├── 2-generate-hook.ts            # Legacy hook mapper (Instagram pipeline)
    └── 3-post-reel.ts                # Legacy Remotion + Instagram Graph API publisher
```

---

## 🛠️ 100% Free Setup Guide

### Prerequisites
* **Node.js `20+`** and **`npm`**
* **`ffmpeg` & `ffprobe`** (`sudo apt install -y ffmpeg` on Ubuntu; `brew install ffmpeg` on macOS)
* **Cloud Server (Optional, $0/mo):** Oracle Cloud **Always Free** ARM VM (`VM.Standard.A1.Flex` gives up to **4 OCPUs, 24 GB RAM, and 200 GB total disk storage** free forever).

### Step 1: Clone & Install
```bash
git clone https://github.com/smokevicky/AutoReel.ts.git
cd AutoReel.ts
npm install
cp .env.example .env
```

### Step 2: Free AI API Keys
1. **Google Gemini (`GEMINI_API_KEY` — Primary Video Analyzer):**
   * Create a free API key at [Google AI Studio](https://aistudio.google.com/apikey).
   * Gemini natively ingests raw `.mp4` video + audio via the Gemini File API.
2. **Groq (`GROQ_API_KEY` — Fast Text Strategist Fallback):**
   * Create a free key at [Groq Console](https://console.groq.com/keys) (`openai/gpt-oss-120b` / `20b`).
3. **GLM-4.7-Flash (`GLM_API_KEY` — Optional Tertiary Text Fallback):**
   * OpenAI-compatible chat endpoint (`https://open.bigmodel.cn/api/paas/v4/chat/completions`).

### Step 3: Google Cloud & YouTube OAuth2 Setup (Permanent Token!)
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project.
2. Under **APIs & Services → Library**, enable:
   * **YouTube Data API v3**
   * **YouTube Analytics API**
3. Under **Google Auth platform → Branding** (or *OAuth consent screen*):
   * Choose **External**, fill App Name and support/developer emails.
   * Add **Application home page** (e.g., `https://github.com/smokevicky/AutoReel.ts`) and **Application privacy policy link** (e.g., `https://github.com/smokevicky/AutoReel.ts/blob/main/PRIVACY.md`), plus the domain under **Authorized domains**.
   * Save Branding.
4. **CRITICAL — Avoid 7-Day Token Expiry (`invalid_grant`):**
   * Go to **Google Auth platform → Audience**, add your channel Gmail under **Test users**, and click **Publish app → Confirm** to switch Publishing Status from **`Testing`** to **`In production`**.
   * *Why:* Refresh tokens generated in `Testing` mode automatically expire every **7 days**. Tokens generated while `In production` stay valid indefinitely for personal use (you only click *Advanced → Continue* once during initial auth).
5. Under **Clients → Create Client**, choose **Desktop app**, and copy **`GOOGLE_CLIENT_ID`** and **`GOOGLE_CLIENT_SECRET`** into `.env`.
6. Generate your permanent refresh token:
   ```bash
   npm run yt:auth -- --channel=ai-gone-wild
   ```
   Open the printed link, sign in as the target YouTube channel/Brand Account, paste the redirected `http://localhost/...` URL, and save the printed `YOUTUBE_REFRESH_TOKEN=...` to `.env`.

### Step 4: Meta WhatsApp Cloud API Setup ($0 Free Tier)
1. Open [Meta App Dashboard](https://developers.facebook.com/apps) → **Create App** → use case **Connect with customers through WhatsApp** → connect a Business Portfolio.
2. Go to **WhatsApp → API Setup**:
   * Copy **Phone number ID** (`WHATSAPP_PHONE_NUMBER_ID`) and **WhatsApp Business Account ID**.
   * Under **To**, add your phone number and verify via the 5-digit WhatsApp OTP.
3. **Create a Never-Expiring System User Token (`WHATSAPP_TOKEN`):**
   * Go to [Meta Business Settings → System Users](https://business.facebook.com/latest/settings/system_users) → **Add** Admin System User → **Assign Assets** (your Meta App + WhatsApp Account with Full Control) → **Generate Token** (Expiration: **Never**, permissions: `whatsapp_business_messaging`, `whatsapp_business_management`).
4. **Approved Notification Template (`WHATSAPP_TEMPLATE_NAME`):**
   * Create a **UTILITY** template named `yt_upload_alert` (Note: Meta rejects variables at the very start or end of template text):
     ```text
     YouTube Short Uploaded! Title: {{1}} | Scheduled: {{2}} | Link: {{3}} - AutoReel
     ```
   * *Fallback behavior:* Until `yt_upload_alert` is `APPROVED` (or outside Meta's 24h customer-service reply window), [`whatsapp-notifier.ts`](scripts/youtube/whatsapp-notifier.ts) automatically cascades: `yt_upload_alert` → free-form `text` (works 24h after replying `"Hi"`) → pre-approved `hello_world` template.

### Step 5: Environment Variables (`.env`)
```env
# AI Providers
GEMINI_API_KEY=your_gemini_api_key
GROQ_API_KEY=your_groq_api_key
GLM_API_KEY=your_glm_api_key

# Google Cloud OAuth2 (Shared Client)
GOOGLE_CLIENT_ID=your_google_desktop_client_id
GOOGLE_CLIENT_SECRET=your_google_desktop_client_secret

# Per-Channel YouTube Refresh Tokens (mapped in channels.json via refreshTokenEnvKey)
YOUTUBE_REFRESH_TOKEN=your_channel_1_refresh_token
# YOUTUBE_REFRESH_TOKEN_CHANNEL2=your_channel_2_refresh_token

# Meta WhatsApp Cloud API (Shared across all your channels)
WHATSAPP_TOKEN=your_permanent_system_user_token
WHATSAPP_PHONE_NUMBER_ID=your_whatsapp_phone_number_id
WHATSAPP_TO=+91XXXXXXXXXX
WHATSAPP_TEMPLATE_NAME=yt_upload_alert

# Optional Telegram Backup Alert
# BOT_TOKEN=your_telegram_bot_token
# TELEGRAM_ALERT_CHAT_ID=your_telegram_chat_id
```

---

## 📈 Scalable Multi-Channel & Multi-Folder Guide

Everything scales horizontally via [`channels.json`](channels.json). Every channel is completely isolated in its source folder, OAuth refresh token, schedule, micro-niche keywords, and `logs/channels/<id>/` state—while sharing one WhatsApp notification pipe.

### `channels.json` Field Reference
| Field | Description |
|---|---|
| `id` | Unique slug used in CLI `--channel=<id>` and `logs/channels/<id>/` |
| `enabled` | `true` to include in `--all` runs, `false` to pause without deleting config |
| `channelName` / `channelHandle` | Display name & `@handle` shown in Gemini prompts and WhatsApp alerts |
| `channelId` | YouTube `UC...` Channel ID (used for RSS trend/context lookup) |
| `videoDir` | Dedicated source folder on the server containing `.mp4` clips for this channel |
| `refreshTokenEnvKey` | Env var name holding this channel's `YOUTUBE_REFRESH_TOKEN` |
| `clientIdEnvKey` / `clientSecretEnvKey` | *(Optional)* Override if a channel uses a separate Google Cloud project |
| `targetAudience` / `nicheDescription` | Injected directly into Gemini & Strategist prompts |
| `microNicheKeywords` | Word-boundary keywords prioritized by Tier-2 picker while warming up |
| `requiredHashtags` | Tags always included for this channel (e.g., `["#shorts", "#aigonewild"]`) |
| `slotsByDay` | Day-by-day IST posting slots (`monday` .. `sunday`) |

### How to Add a New Channel in 2 Minutes
1. **Create & upload its source folder** to your cloud server:
   ```bash
   rsync -az --include='*.mp4' --exclude='*' /local/path/to/videos/ ubuntu@<SERVER_IP>:~/videos/channel2/
   ```
2. **Add a new entry** to [`channels.json`](channels.json):
   ```json
   {
     "id": "channel-2",
     "enabled": true,
     "channelName": "My Second Channel",
     "channelHandle": "@my_second_channel",
     "channelId": "UCxxxxxxxxxxxxxxxxxxxxxx",
     "videoDir": "/home/ubuntu/videos/channel2",
     "refreshTokenEnvKey": "YOUTUBE_REFRESH_TOKEN_CHANNEL2",
     "targetAudience": "under_25",
     "nicheDescription": "Sci-fi and anime AI battles",
     "microNicheKeywords": ["anime", "naruto", "goku", "cyberpunk"],
     "requiredHashtags": ["#shorts", "#animeai"],
     "slotsByDay": {
       "monday": ["18:00", "21:30"],
       "tuesday": ["18:00", "21:30"],
       "wednesday": ["18:00", "21:30"],
       "thursday": ["18:00", "21:30"],
       "friday": ["18:00", "21:30"],
       "saturday": ["12:00", "21:30"],
       "sunday": ["12:00", "21:30"]
     }
   }
   ```
3. **Authorize the new channel once:**
   ```bash
   npm run yt:auth -- --channel=channel-2
   ```
   Sign in as the second channel's Google/Brand Account and paste the printed `YOUTUBE_REFRESH_TOKEN_CHANNEL2=...` into `.env`.
4. **Test & schedule:**
   ```bash
   npm run yt:dry-run -- --channel=channel-2
   ```
   Then add its cron upload times (pointing `--channel=channel-2`)—while `yt:audit`, `yt:optimize`, and `yt:catalog` automatically cover **all enabled channels** by default!

---

## 💻 Available NPM Scripts & CLI Flags

| Command | Behavior |
|---|---|
| `npm run build` | Type-checks the entire TypeScript codebase (`tsc`) |
| `npm run yt:auto` | Runs live upload for the first enabled channel (or `--channel=<id>`, or `--all`) |
| `npm run yt:dry-run` | Simulates pick + Gemini video analysis without uploading or moving files |
| `npm run yt:auth -- --channel=<id>` | Interactive OAuth2 flow that prints `<refreshTokenEnvKey>=...` |
| `npm run yt:audit` | Runs 4h growth audit, 20-Short median, 3x-hit streak lock & comment replies across **all enabled channels** (add `-- --brief` to force a WhatsApp briefing immediately) |
| `npm run yt:optimize` | Rewrites titles on 48h+ Shorts with `< 500` views across **all enabled channels** |
| `npm run yt:catalog -- --limit=5` | Pre-indexes uncataloged `.mp4`s into `video-catalog.json` using isolated quota models |

---

## ⏰ Production Deployment on Oracle Cloud (Cron)

1. Sync code and install on the server:
   ```bash
   rsync -az --exclude 'node_modules' --exclude '.git' --exclude 'out' --exclude 'dist' ./ ubuntu@<SERVER_IP>:~/AutoReel.ts/
   ssh ubuntu@<SERVER_IP> "cd ~/AutoReel.ts && npm install && mkdir -p logs"
   ```
2. Set the server/cron timezone to IST (`CRON_TZ=Asia/Kolkata`) and configure `crontab -e`:
   ```cron
   CRON_TZ=Asia/Kolkata

   # Channel 1 (@ai_gone_wild_1995) — Direct PUBLIC Uploads + WhatsApp Alerts
   30 16 * * 1-5 cd /home/ubuntu/AutoReel.ts && /usr/bin/npm run yt:auto -- --channel=ai-gone-wild >> /home/ubuntu/AutoReel.ts/logs/yt-auto.log 2>&1
   30 11 * * 6,0 cd /home/ubuntu/AutoReel.ts && /usr/bin/npm run yt:auto -- --channel=ai-gone-wild >> /home/ubuntu/AutoReel.ts/logs/yt-auto.log 2>&1
   0 21 * * *    cd /home/ubuntu/AutoReel.ts && /usr/bin/npm run yt:auto -- --channel=ai-gone-wild >> /home/ubuntu/AutoReel.ts/logs/yt-auto.log 2>&1

   # Global 24x7 Optimization & Auditing Loops (cover all enabled channels in channels.json)
   0 2 * * *     cd /home/ubuntu/AutoReel.ts && /usr/bin/npm run yt:catalog -- --limit=5 >> /home/ubuntu/AutoReel.ts/logs/yt-catalog.log 2>&1
   0 12 * * *    cd /home/ubuntu/AutoReel.ts && /usr/bin/npm run yt:optimize >> /home/ubuntu/AutoReel.ts/logs/yt-optimize.log 2>&1
   0 */4 * * *   cd /home/ubuntu/AutoReel.ts && /usr/bin/npm run yt:audit >> /home/ubuntu/AutoReel.ts/logs/yt-audit.log 2>&1
   ```
   *(Tip: To add Channel 2 uploads, just add cron lines with `--channel=channel-2`—`yt:catalog`, `yt:optimize`, and `yt:audit` already iterate over every enabled channel in `channels.json`!)*

---

## 🔥 Viral Shorts Playbook: Built-In Tips, Tricks & Rules

These mechanics are grounded in official YouTube Shorts guidance (`Viewed vs. Swiped Away`) and the 3,098-Shorts AI data study (`mq-lTGn-ykM`):

### 1. The 77% Idea & Format Rule + Viral Streaks (`19% → 38%`)
* **77% of view variation** comes from your **core concept & repeatable format**, not posting time tricks or hashtag stuffing.
* **20-Short Baseline Median:** [`ai-growth-auditor.ts`](scripts/youtube/ai-growth-auditor.ts) tracks your median views across mature Shorts (`>= 24h` old).
* **3x / 5x Hit Streak Locking:** When a Short hits **3x+ your median**, your odds of landing another hit on the next 5 Shorts **double (`19% → 38%`)** *only if you stick to that winning concept*. The auditor automatically alerts you on WhatsApp and **locks the next 5 uploads** onto those winning `themeKeywords`.
* **20–30 Shorts Pivot Warning:** If 20+ mature uploads produce zero `3x+` hits, the daily briefing flags a pivot signal.

### 2. Micro-Niche Coherence First (Stop Cold-Start Whiplash)
* Uploading unrelated sub-niches back-to-back (*Disney Princesses* → *Naruto* → *Historical Warriors*) confuses YouTube's seed audience classifier and traps Shorts at `< 10` views.
* Tier 2 of [`video-picker.ts`](scripts/youtube/video-picker.ts) uses word-boundary matching against `microNicheKeywords` (e.g., Marvel/DC/Superheroes first) so YouTube learns **one core fandom** cleanly before expanding, with automatic random fallback so uploads never fail.

### 3. `Viewed vs. Swiped Away` (`> 70%–80%`) & Clean Video Hashing
* **Frame 1 (0–1.5s, Sound Off):** Viewers must understand what's happening in the very first frame with sound off; otherwise swipe-away spikes kill Shorts feed reach.
* **No Ugly Overlays or Speed Distortion:** Videos stay at `1.0x` original speed with untouched punchy audio (`-c:a copy`), zero text boxes, and zero progress bars.
* **Fresh File Hash & Metadata Strip (`-map_metadata -1`):** [`video-enhancer.ts`](scripts/youtube/video-enhancer.ts) strips source social metadata and writes a fresh `crf 18` H.264 stream hash so YouTube never throttles uploads as duplicate scraped files.

### 4. Search-First Descriptions & Targeted Hashtags
* **Never repeat generic titles** (e.g., *"The Ultimate Character Fusion with AI"*). Always name the **exact characters** seen in the video within `< 68` chars so mobile Shorts titles don't truncate.
* **3-Line Search-First Description:**
  1. **Line 1 (~140 chars):** Pure YouTube search keywords (characters + franchise + AI style) so Search/Suggested viewers boost retention even if the initial Shorts shelf is slow.
  2. **Line 2:** Short debate/vote question.
  3. **Line 3:** `5–7` focused hashtags (always `#shorts` + channel tag + exact franchises; **never** stuff unrelated viral tags, which tank retention!).

### 5. Comment Loops (> 100% Retention) & 48h Rescue
* **Debate-Bait First Comment + 4h Auto-Replies:** Every upload immediately posts a polarizing question (`commentThreads.insert`), and the auditor replies to viewer comments—keeping viewers reading/arguing while the Short **loops in the background** (`> 100%` APV).
* **48-Hour Title Auto-Optimizer:** Shorts sitting `< 500` views after 48 hours automatically receive a fresh curiosity/battle title. **Never delete & re-upload** stalling Shorts (official guidance notes that triggers spam filters).

### 6. Monetization & Originality Warning (Feb 1, 2027 YPP Rules)
* From **Feb 1, 2027**, YouTube Partner Program requirements increase (1,000 subs + 20M Shorts views / 90 days for new channels, and 10M / 90 days ongoing for Shorts ad revenue; 500 subs + 3M views unlocks fan funding).
* Purely templated/reused clips without transformative elements risk *Reused Content* rejection—if pivoting after 20–30 uploads, consider adding unique AI voiceover storytelling or commentary hooks.

---

## 🔧 Troubleshooting & Common Gotchas

| Symptom | Cause | Fix |
|---|---|---|
| `invalid_grant` after 7 days | Google Cloud OAuth app left in `Testing` mode | Switch **Google Auth platform → Audience** to **`In production`** (requires Homepage + Privacy Policy URLs in Branding) and re-run `npm run yt:auth` once. |
| WhatsApp API returns `200 OK` but no phone message | Meta `type: "text"` silently drops outside the 24h reply window | Wait for `yt_upload_alert` template `APPROVED` status, reply `"Hi"` in WhatsApp to open a 24h window, or rely on the automatic `hello_world` fallback. |
| Gemini `429` quota exhaustion | Nightly cataloger shared `gemini-3.5-flash` with uploader | `catalog-videos.ts` uses separate models (`gemini-3.1-flash-lite` / `gemini-3.7-flash`) capped at `--limit=5`, while `gemini-analyzer.ts` fast-fails on `429` into `2.5-flash` → Catalog + Groq `openai/gpt-oss-120b` → deterministic fallback. |
| `yt:auto` hung or blocked | Slow/retired AI endpoint without timeout | All AI & Meta `fetch()` calls enforce `12s–45s` timeouts (`AbortSignal.timeout` / `Promise.race`). |
| Auditor reports an old fixed error | Old error still inside tail of `yt-auto.log` | `ai-growth-auditor.ts` parses only the latest `YOUTUBE SHORTS AGENT` run block in `yt-auto.log`. |

---

## 📜 License
Private & Proprietary — Built for **AI Gone Wild** & multi-channel automated scaling.
