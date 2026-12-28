# Deploying BreakTheMachine (free)

The app is one Node.js service (API + dashboard + background worker) and a MongoDB database.
We use **MongoDB Atlas** (free M0 database) and **Render** (free web service, uses `api/Dockerfile`).

## 1. Database: MongoDB Atlas
1. Sign up at https://www.mongodb.com/cloud/atlas and create a free **M0** cluster (region: Mumbai or Singapore).
2. **Database Access** → add a database user with a strong password.
3. **Network Access** → add `0.0.0.0/0` (Render's free plan has no fixed IP).
4. **Connect → Drivers** → copy the connection string and put the database name in it:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/breakthemachine?retryWrites=true&w=majority`

## 2. App: Render
1. Sign up at https://render.com with GitHub.
2. **New → Blueprint** → pick this repository. Render reads `render.yaml`.
3. Fill in the values it asks for:
   | Key | Value |
   |---|---|
   | `MONGODB_URI` | the Atlas string from step 1 |
   | `ALLOWED_ORIGINS` | your Render URL, e.g. `https://breakthemachine.onrender.com` |
   | `JUDGE_BASE_URL`, `JUDGE_API_KEY`, `JUDGE_MODEL` | the model that grades answers (e.g. Gemini or Groq, free) |
   | `TARGETS` | optional JSON list of models that every user can red-team, see `api/.env.example`. Users can also connect their own on the site |
   | `GITHUB_TOKEN` | optional |
   `JWT_SECRET` is generated automatically.
4. Click **Apply**. The first build takes about 5 minutes. Open the URL when it shows **Live**.
5. If the URL differs from what you put in `ALLOWED_ORIGINS`, fix it under **Environment** and redeploy.

Never commit keys. They live only in the Render dashboard (and in your local `api/.env`, which git ignores).

## Notes
- The free plan sleeps after 15 minutes without visits; the first request then takes 30-60 s. Open the site a minute before a demo.
- Every push to `main` redeploys automatically.
- Judges can verify results at `https://YOUR-URL/#/replay`, or offline with `cd api && npm install && npm run reproduce`.
