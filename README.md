🧠 Brainrot Battle — Gen Z vs Millennials
A mobile-first, real-time multiplayer meme and internet-culture quiz. Built with HTML, CSS, JavaScript, Supabase and GitHub Pages.
Features
Create private rooms with six-character invite codes
Join from another device using a room code or invite URL
Live player lobby and team roster
Gen Z vs Millennials team scoring
Ten timed questions, one answer per player per question
Server-side answer checking and scoring through Supabase RPC
MVP, team winner, results sharing and host-controlled rematches
Responsive layout for phones and desktops
Stack
Static frontend: HTML/CSS/vanilla JavaScript
Backend: Supabase (Postgres, Auth, Realtime, RPC)
Hosting: GitHub Pages
1. Create Supabase project
Create a free project at https://supabase.com/dashboard.
In Authentication > Providers, enable Anonymous Sign-Ins.
Open SQL Editor, create a new query, paste all of supabase-schema.sql, and run it.
In Project Settings > API, copy the Project URL and anon/public key (or publishable key).
2. Configure the frontend
Open config.js and replace:
https://YOUR-PROJECT.supabase.co with your Supabase Project URL.
YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY with your anon/public/publishable key.
The anon/publishable key is intended for browser use when Row Level Security is enabled. Never use the service_role key in frontend code or commit it to GitHub.
3. Deploy to GitHub Pages
Create a public GitHub repository, e.g. brainrot-battle.
Upload index.html, style.css, game.js, config.js, supabase-schema.sql, README.md, and .gitignore.
Open repository Settings > Pages.
Under Build and deployment, choose Deploy from a branch.
Select branch main and folder / (root), then Save.
Wait for deployment. Your site will be https://YOUR-USERNAME.github.io/brainrot-battle/.
4. Test multiplayer
Open the deployed URL in one browser/device.
Enter a nickname and choose Gen Z or Millennial.
Create a room and copy the invite link.
Open the invite link on a second device/browser (or incognito window).
Enter another nickname and choose the other generation.
Host starts when at least two players are in the lobby.
For a quick local test, run a static server from this folder, for example: python -m http.server 8000 Then visit http://localhost:8000.
Important notes
This is a community-game MVP, not a hardened commercial game. Anonymous accounts and room codes make joining easy, but public games can be disrupted by spam or malicious clients.
The host's browser advances the round timer. Keep the host tab open and active. A production release should move game orchestration to Edge Functions or another trusted server.
Room and player read policies are intentionally permissive to support public room-code play. Before a large public launch, add rate limiting, room expiry, host handoff, stronger membership checks, moderation/reporting, and server-controlled game progression.
Google Fonts and the Supabase JS SDK are loaded from CDNs, so players need internet access.
The included questions are a starter set. Add more questions to bb_questions and update the round-selection logic before expanding beyond ten rounds.
License
MIT