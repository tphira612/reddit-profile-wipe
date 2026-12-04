# Reddit Profile Wipe &nbsp;[![Install Reddit Profile Wipe](https://img.shields.io/badge/Install-Click%20here-d93a00?style=for-the-badge)](https://github.com/tphira612/reddit-profile-wipe/releases/latest/download/reddit-profile-wipe.user.js)

Mass delete your own Reddit comments and posts, right from reddit.com, in the browser you already use.
No API keys, no passwords, no setup.

> 🔒 **Worried about security? [See exactly what this script can and can't do with your account.](#-is-this-safe)**

## Install

### Step 1: Get a userscript manager

Pick **one** and add it to your browser. If you already have one, skip to step 2.

<table>
  <tr>
    <td align="center" width="200">
      <a href="https://www.tampermonkey.net/"><img src="https://raw.githubusercontent.com/Tampermonkey/tampermonkey/master/images/icon.png" width="64" alt="Tampermonkey logo"></a><br>
      <a href="https://www.tampermonkey.net/"><b>Tampermonkey</b></a><br>
      <sub>Chrome · Edge · Firefox · Safari · Opera</sub>
    </td>
    <td align="center" width="200">
      <a href="https://violentmonkey.github.io/get-it/"><img src="https://raw.githubusercontent.com/violentmonkey/violentmonkey/master/src/resources/icon.svg" width="64" alt="Violentmonkey logo"></a><br>
      <a href="https://violentmonkey.github.io/get-it/"><b>Violentmonkey</b></a><br>
      <sub>Chrome · Edge · Firefox</sub>
    </td>
    <td align="center" width="200">
      <a href="https://addons.mozilla.org/firefox/addon/greasemonkey/"><img src="https://raw.githubusercontent.com/greasemonkey/greasemonkey/master/skin/icon.svg" width="64" alt="Greasemonkey logo"></a><br>
      <a href="https://addons.mozilla.org/firefox/addon/greasemonkey/"><b>Greasemonkey</b></a><br>
      <sub>Firefox</sub>
    </td>
  </tr>
</table>

> **Using Chrome or Edge with Tampermonkey?** Open the extension's **Details** page and turn on
> **Allow User Scripts**, or scripts won't run.

### Step 2: Install Reddit Profile Wipe

[![Install Reddit Profile Wipe](https://img.shields.io/badge/Install-Reddit%20Profile%20Wipe-d93a00?style=for-the-badge)](https://github.com/tphira612/reddit-profile-wipe/releases/latest/download/reddit-profile-wipe.user.js)

Click the button above, then click **Install** on the page that opens. Updates install automatically.

## How to use

1. Go to [reddit.com](https://www.reddit.com) while logged in and open **your profile**
   (click your avatar, then **View Profile**).
2. Click the orange **Wipe** button in the bottom-right corner. It only appears on your own profile.

   <img src="docs/wipe-button.png" width="560" alt="An example Reddit profile page with the orange Wipe button in the bottom-right corner">
3. Pick what to delete, then click **Start**. **Dry run** is on by default, so the first run only *shows*
   what would be deleted (in yellow).
4. Happy with the list? Untick **Dry run**, click **Start** again, and confirm.

<img src="docs/panel-preview.png" width="420" alt="The Reddit Profile Wipe panel previewing what would be deleted">

### Options

| Option | What it does |
|---|---|
| **Comments / Posts** | What to delete |
| **Delete right away** | Deletes each item immediately |
| **Edit to gibberish first, then delete** | Replaces the text with random characters before deleting, so archive sites are less likely to keep the original. Link and image posts have no text, so they're just deleted. |
| **Only older than (days)** | Keeps anything newer. For example, `30` keeps the last month. |
| **Only these subreddits** | For example, `pics funny`. Leave blank for all. |
| **Dry run** | Preview only. Deletes nothing. |

### Reading the results

<img src="docs/panel-run.png" width="420" alt="The Reddit Profile Wipe panel while deleting, with green deleted lines and a red failed line">

- 🟢 **green:** deleted
- 🔴 **red:** failed, with the reason. Click **Start** again later to retry.
- 🟡 **yellow:** dry run preview
- ⚪ **white:** progress, such as scanning or waiting for Reddit's rate limit

Keep the tab open while it runs. **Refreshing the page is fine:** the panel reopens with your settings and
the wipe picks up where it left off.
**Stop** halts after the current item. **x** only hides the panel (the wipe keeps going), and the
**Wipe** button brings it back.

<details>
<summary><b>How fast is it?</b></summary>

As fast as Reddit allows over time, without ever bursting. Reddit gives each account a budget of
requests that refills every few minutes and tells the browser how much is left. Spending it all at once trips
a stricter limit that blocks Reddit entirely for a while, so the script spreads requests evenly across the
window: the fastest steady pace that never runs out. It never sends more than one request a second and keeps
some budget spare so Reddit still works normally for you while it runs.

Deleting takes 1 request per item and gibberish mode takes 2, so gibberish mode is about half as fast. The real
speed depends on the budget Reddit gives your account; the panel shows it when a run starts.

If you see *"Reddit asked to slow down. Waiting…"*, that's normal. Leave the tab open and it continues by
itself. Avoid refreshing Reddit during the wait, because extra requests can make the wait longer. Dry runs use the same budget, so a dry run right
before a real run can make the real run start with a short wait.

Reddit only lists your newest ~1,000 items at a time. If you have more than that, the script also scans
*top*, *controversial* and *hot*, and keeps going until nothing is left. Otherwise it scans once.
</details>

<details>
<summary><b>Troubleshooting</b></summary>

| Problem | Fix |
|---|---|
| No **Wipe** button | It only shows on your own profile page (`reddit.com/user/your-name`). Also make sure the userscript manager and the script are both turned on. On Chrome or Edge, turn on **Allow User Scripts** (see Step 1). Refresh the page. |
| "Not logged in" | Log in to Reddit in that tab, refresh, and try again. |
| "Reddit refused the request (403)" | Go to [old.reddit.com](https://old.reddit.com) (same login) and use the Wipe button there. |
| "Done. 0 item(s) deleted" but you have posts or comments | The panel shows how many items Reddit listed. For some accounts Reddit's **Comments** tab is empty while **Overview** still shows everything; the script reads Overview too, so update to the latest version (click Install again). If your profile hides content from others (a **Showing all content** bar), set it to show everything in **Settings → Profile**, run the wipe, then switch it back. Still 0? [Open an issue](https://github.com/tphira612/reddit-profile-wipe/issues). |
| Some items say FAILED | Click **Start** again later. Items in removed, archived or locked threads can sometimes fail. |
| Reddit shows "429 Too Many Requests" | Reddit is temporarily blocking your browser for too many requests. Wait 10–15 minutes without refreshing, then try again. The script waits too, in every tab. |
| It stopped partway | Click **Start** again and it continues with what's left. A refresh resumes automatically (within 30 minutes, in the same tab). |
</details>

## 🔒 Is this safe?

It only does what you click, only on reddit.com, and only to your own account.

**What it does:**
- ✅ Uses the Reddit login already in your browser, the same as clicking "delete" yourself.
- ✅ Only talks to reddit.com. Every request in the code is a reddit.com path, such as `/api/del`.
- ✅ Only touches posts and comments written by the logged-in account. Each item is checked against your username first.
- ✅ Waits for you. Nothing happens until you click **Start**, dry run is on by default, and real deletion asks you to confirm.

**What it never does:**
- ❌ Never sees, stores or sends your password.
- ❌ No outside servers, analytics, tracking or downloads.
- ❌ No special browser permissions (`@grant none`), and it runs only on `www.reddit.com` and `old.reddit.com` (the `@match` lines).

**Check it yourself:** it's a single readable file, [`reddit-profile-wipe.user.js`](reddit-profile-wipe.user.js), a few hundred
lines with no dependencies and no minified code. Your userscript manager also shows you the full source on the
install page, before you click Install.

**Good to know:**
- ⚠️ Deleting is **permanent**. Reddit has no undo, so run a dry run first.
- ⚠️ Copies that other sites or people already saved can't be removed by any tool.
- ⚠️ Automating actions on your account is at your own risk under Reddit's terms. The script stays inside the
  rate limit Reddit sets, but no tool can guarantee how Reddit treats it.

## Publishing updates (maintainers)

Raise `@version` at the top of `reddit-profile-wipe.user.js` and push to `main`. A GitHub Action publishes it as a
new release, which is what the Install button and everyone's automatic updates download. A push without a
version bump doesn't reach users.

## License

[MIT](LICENSE)
