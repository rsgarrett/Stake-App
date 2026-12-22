# Auth email codes — Supabase dashboard settings

The app can reset a password and optionally sign in with a 6-digit email code. Custom SMTP and the email templates live in the Supabase dashboard; this repo cannot change them. Until those settings are saved, codes may not arrive. The sign-in screens tell people they can ask a stake administrator for a new sign-in link. They do not claim that an email was delivered.

Production Site URL: `https://stake-app-zeta.vercel.app`

## URL configuration

In **Authentication → URL Configuration**:

| Setting | Value |
| --- | --- |
| Site URL | `https://stake-app-zeta.vercel.app` |
| Redirect URLs | `https://stake-app-zeta.vercel.app/auth/callback` |
| | `https://stake-app-zeta.vercel.app/auth/reset-password` |
| | `https://stake-app-zeta.vercel.app/**` (optional wildcard for preview deploys) |

Admin **Copy a new sign-in link** still lands on `/auth/reset-password`. Keep that URL on the allow list.

For local development, also allow `http://localhost:3000/auth/callback` and `http://localhost:3000/auth/reset-password`.

## Code length and expiry

In **Authentication → Sign In / Providers → Email**:

- Email OTP length: **6 digits** (the screens accept a 6-digit code).
- Email OTP expiration: **3600 seconds** (1 hour) is the usual default. Do not set more than 86400 seconds.
- Changing OTP expiration also changes how long recovery and magic links stay valid.

A user can request another code about once every 60 seconds. The app also waits 60 seconds before enabling **Resend code**.

## Email templates that must include `{{ .Token }}`

Edit these in **Authentication → Email Templates**. Include the 6-digit `{{ .Token }}`. Do not rely on `{{ .ConfirmationURL }}` for the two flows below: a link only works in the browser that requested it, and some mail scanners open links and use up the token.

Leave **Invite user** and any admin-copied recovery links working as they do today. Admin recovery links are generated as URLs and still open `/auth/reset-password`; they do not use the Reset password email body.

### Reset password

Subject: `Your Stake App password reset code`

```html
<h2>Reset your Stake App password</h2>
<p>Enter this 6-digit code in the app:</p>
<p style="font-size: 24px; letter-spacing: 0.2em;"><strong>{{ .Token }}</strong></p>
<p>The code expires in about an hour and can be used once. If you did not ask to reset your password, you can ignore this email.</p>
```

### Magic link or OTP (email-code sign-in)

Subject: `Your Stake App sign-in code`

```html
<h2>Your Stake App sign-in code</h2>
<p>Enter this 6-digit code in the app:</p>
<p style="font-size: 24px; letter-spacing: 0.2em;"><strong>{{ .Token }}</strong></p>
<p>The code expires in about an hour and can be used once. If you did not try to sign in, you can ignore this email.</p>
```

Email-code sign-in uses `shouldCreateUser: false`, so an unknown email does not get an account. The screens never say whether an email has a seat.

### Confirm signup

Stake accounts are created by leadership, not by public signup. If **Confirm email** is on, still add `{{ .Token }}` to **Confirm signup** so a first-time message is a code rather than a browser-only link:

```html
<h2>Confirm your Stake App email</h2>
<p>Enter this 6-digit code in the app:</p>
<p style="font-size: 24px; letter-spacing: 0.2em;"><strong>{{ .Token }}</strong></p>
```

## SMTP

The built-in Supabase mailer is limited (about 2 emails per hour) and is not suitable for a stake. Set up **custom SMTP** before relying on codes in production. Until SMTP and the templates above are in place, use **Set a new password** or **Copy a new sign-in link** in Settings.
