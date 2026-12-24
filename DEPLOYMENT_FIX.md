# Login deployment fix

## Important finding
This project does **not** use Firebase Authentication. Its login and signup are handled by the Node.js server in `server.js`, using the `/api/auth/login` and `/api/auth/signup` endpoints and a local SQLite database. The browser code calls same-origin `/api/...` routes.

Firebase Email/Password being enabled does not connect this application to Firebase Auth. If only the `public/` folder was deployed to Firebase Hosting, Firebase Hosting serves the pages but does not run this Node.js API server. The login request then fails, which explains the generic “Something went wrong” message.

## Correct deployment
Deploy the **whole project folder** to a Node.js host that supports persistent disk storage (for example, Render or Railway), not just the `public/` folder to static hosting. Use Node.js 22.13 or newer. Keep the app and `/api` endpoints on the same origin so its session cookies work.

1. Deploy this folder as a Node web service.
2. Build command: leave blank (there are no npm dependencies).
3. Start command: `npm start`.
4. Set environment variables from `.env.example` in the host dashboard. Set `NODE_ENV=production`, `BASE_URL` to the exact HTTPS URL of the deployed site, and `TRUST_PROXY=1` when the host uses one reverse proxy.
5. Attach a persistent disk and set `DB_PATH` to a path on that disk, so accounts and bookings survive restarts.
6. Create the owner account on the server using `npm run admin -- owner@example.com "Owner Name"` and follow the password prompt. Do not put the password in a public repository or share it in chat.
7. Open the deployed HTTPS site and create/test a normal customer account.

Do not enable Firebase Auth as a substitute for these steps; this source code does not call Firebase Auth. If you want to keep Firebase Hosting, the Node API must separately be deployed to Cloud Run and Firebase Hosting must be configured with a secure rewrite to that service. That is a separate deployment configuration and is not included in this ZIP.

## Test
Run `npm test`. The included 14 tests should pass on Node 22.13+.
