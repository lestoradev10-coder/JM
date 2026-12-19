# JM Alumni Meet 2027 - Deploy Guide (Vercel + Neon)

## 1. Create the database (Neon)
1. Go to https://neon.tech and sign in, then click **Create project**.
2. Open **SQL Editor**, paste everything from `neon.sql`, click **Run**.
3. On the project **Dashboard** click **Connect**, copy the connection string
   (starts with `postgresql://` and ends with `?sslmode=require`). This is your `DATABASE_URL`.

## 2. Get a Gmail App Password (for emails)
1. Google Account > Security > turn on **2-Step Verification**.
2. Search "App passwords", create one named "JM Alumni", copy the 16 letters.
   This is `SMTP_PASS`; your Gmail address is `SMTP_USER`.

## 3. Put the code on GitHub
1. Create a new GitHub repository.
2. Upload all files from the zip (the `.env` file and `node_modules` must NOT be uploaded, only `.env.example`).

## 4. Deploy on Vercel
1. https://vercel.com > **Add New > Project** > import the GitHub repository.
2. Framework preset: set to **Other**. Do not change build settings (Vercel runs `npm install` automatically and uses `vercel.json`).
3. Open **Environment Variables** and add every variable from the table below.
4. Click **Deploy**.

## 5. Environment variables
| Name | Required | Value |
|---|---|---|
| DATABASE_URL | Yes | Neon connection string |
| SECRET_KEY | Yes | Long random text |
| ADMIN_USERNAME | Yes | e.g. admin |
| ADMIN_PASSWORD | Yes | Strong password |
| SMTP_HOST | Yes | smtp.gmail.com |
| SMTP_USER | Yes | Your Gmail address |
| SMTP_PASS | Yes | Gmail App Password |
| DEMO | For testing | 1 = dummy checkout. Remove/0 for live PhonePe |
| PHONEPE_CLIENT_ID | Live only | From PhonePe dashboard |
| PHONEPE_CLIENT_SECRET | Live only | From PhonePe dashboard |
| PHONEPE_CLIENT_VERSION | Live only | 1 |
| PHONEPE_ENV | Live only | sandbox or production |
| BASE_URL | No | Only for a custom domain |
| PAY_HOLDER, PAY_BANK, PAY_ACCOUNT, PAY_IFSC, PAY_UPI | No | Bank details (optional) |

After changing any variable, go to **Deployments > ... > Redeploy**.

## 6. Test
1. Open your site, click Register Now, fill the form.
2. Admin: `https://YOUR-SITE/admin/login`.
3. Click **Mail** on a PAID row to send the badge mail.
4. Before the event, delete test rows (see the end of `neon.sql`).

## 7. Go live with real payments
1. Set `PHONEPE_CLIENT_ID`, `PHONEPE_CLIENT_SECRET`, `PHONEPE_ENV=production`.
2. Remove `DEMO` (or set it to 0). Redeploy.

## Mails
- Automatic mail (when status becomes PAID): no badge.
- Admin **Mail** button: sends the badge PDF.
Print badges at 100 x 140 mm, "Actual size".
