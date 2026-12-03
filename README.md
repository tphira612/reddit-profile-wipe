# Reddit Wipe

Mass delete your own Reddit comments and posts, right from reddit.com, in the browser you already use.

- **No setup:** no API keys, no app registration, no passwords, no config files.
- **Two modes:** delete right away, or edit each item to gibberish first and then delete.
- **See every result:** each item is shown in green when deleted and red when it failed.
- **Doesn't trip rate limits:** it paces itself and waits automatically when Reddit says to slow down.
- Works with **Tampermonkey**, **Violentmonkey** and **Greasemonkey**.

[![Install Reddit Wipe](https://img.shields.io/badge/Install-Reddit%20Wipe-d93a00?style=for-the-badge)](https://github.com/tphira612/reddit-wipe/raw/main/reddit-wipe.user.js)

<img src="docs/panel-preview.png" width="420" alt="The Reddit Wipe panel previewing what would be deleted">

## Install

1. **Install a userscript manager** in your browser (pick one):

   | Manager | Browsers |
   |---|---|
   | [Tampermonkey](https://www.tampermonkey.net/) | Chrome, Edge, Firefox, Safari, Opera |
   | [Violentmonkey](https://violentmonkey.github.io/get-it/) | Chrome, Edge, Firefox |
   | [Greasemonkey](https://addons.mozilla.org/firefox/addon/greasemonkey/) | Firefox |

   > **Chrome / Edge + Tampermonkey:** open the extension's **Details** page and turn on **Allow User Scripts**
   > (older versions: turn on **Developer mode** at `chrome://extensions`). Otherwise scripts won't run.

2. **Click the Install button above** (or open [`reddit-wipe.user.js`](reddit-wipe.user.js) and click **Raw**).
   Your userscript manager opens an install page. Click **Install**.

That's it. Your userscript manager checks for updates automatically, or click the button again to update.

## Use

1. Go to [reddit.com](https://www.reddit.com) and make sure you're logged in.
2. Click the orange **Wipe** button in the bottom-right corner.
3. Choose what to delete:
   - **Comments** and/or **Posts**
   - **Mode:** *Delete right away*, or *Edit to gibberish first, then delete*
   - **Only older than (days):** keep anything newer, e.g. `30` keeps the last month
   - **Only these subreddits:** e.g. `pics funny` (leave blank for all)
4. Leave **Dry run** ticked and click **Start**. Nothing is deleted; yellow lines show what *would* be.
5. Happy with the list? Untick **Dry run**, click **Start**, and confirm.

<img src="docs/panel-run.png" width="420" alt="The Reddit Wipe panel while deleting, with green deleted lines and a red failed line">

| Colour | Meaning |
|---|---|
| 🟢 green `deleted` | Done |
| 🔴 red `FAILED` | Not deleted, with the reason. It isn't retried in this run; click Start again later to retry. |
| 🟡 yellow `would delete` | Dry run preview |
| white | Progress messages, such as scanning or pausing for the rate limit |

Keep the tab open while it runs. Click **Stop** at any time; it finishes the current item and stops.
You can close the panel with **x** and reopen it with the **Wipe** button.

### Why "edit to gibberish first"?

Third-party archive sites sometimes keep a copy of comments. Editing the text before deleting means the
last version they see is random characters. Link and image posts have no text to edit, so they're just
deleted. This mode takes about twice as long.

## How long does it take?

Requests are spaced at least 1.5 seconds apart, and the script reads Reddit's rate-limit headers to pause
*before* running out. Expect roughly **2,000 deletions an hour** (about half that with gibberish mode).

Reddit only lists about 1,000 items at a time per sort order, so the script scans *new*, *top*,
*controversial* and *hot*, then keeps doing passes until nothing is left.

## Is this safe?

Short answer: it only does what you click, only on reddit.com, only to your own account. Specifically:

- **Your password never touches it.** It works with the Reddit login already in your browser, like clicking
  "delete" yourself. It never sees, stores or sends your password.
- **It talks to reddit.com and nothing else.** No analytics, no tracking, no outside servers, no downloads.
  You can check: every request in the code is a relative path such as `/api/del` on reddit.com.
- **It only touches your own posts and comments.** Every item is checked against your username before anything happens.
- **Nothing happens until you click Start.** Dry run is on by default, and deleting for real asks you to confirm first.
- **It's one readable file.** [`reddit-wipe.user.js`](reddit-wipe.user.js) is a few hundred lines with no
  dependencies or minified code. Please read it before installing, as you should with any userscript.
- **It only runs on `www.reddit.com` and `old.reddit.com`**, set by the `@match` lines at the top of the file.
  It has no special permissions (`@grant none`).

Things to know:

- **Deleting is permanent.** Reddit has no undo. Run a dry run first.
- Copies that other sites or people already saved can't be removed by any tool.
- Automating actions on your account is at your own risk under Reddit's terms. The script works at a
  human-like pace to keep load low, but no tool can guarantee how Reddit treats it.

## Troubleshooting

| Problem | Fix |
|---|---|
| No **Wipe** button | Check the userscript manager is enabled and the script is turned on. On Chrome/Edge, enable **Allow User Scripts** (see Install). Refresh the page. |
| "Not logged in" | Log in to Reddit in that tab, refresh, and try again. |
| "Reddit refused the request (403)" | Go to [old.reddit.com](https://old.reddit.com) (same login) and use the Wipe button there. |
| Some items say FAILED | Click Start again later. Items in removed, archived or locked threads can sometimes fail. |
| It stopped partway | Reddit lists items in batches. Click Start again and it continues with what's left. |

## License

[MIT](LICENSE)
