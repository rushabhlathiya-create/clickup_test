# clickup_test
## Login demo

Run `npm install` then `npm run dev`. Auth data (users, session) is stored in localStorage only.

This is a front-end demo with no real security: anyone with access to the browser can read or edit
localStorage and forge a session. Passwords are salted and hashed with PBKDF2, which needs a secure
context (HTTPS or localhost). Sign-up reveals whether an email is registered, which is a known
limitation without a backend.
