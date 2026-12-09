# API keys and data sources

Every source here is optional. SiteGrade works without any of them, and each feature that needs a missing source says so in the app.

Free allowances and prices are set by each provider and change over time. The figures below were checked in December 2026; the provider's own page is the authority.

| Source | Cost | What it unlocks | Where the key goes |
|---|---|---|---|
| [Google Search Console](#google-search-console) | Free | Rankings, clicks and impressions for your sites; Search insights; Index status | A key file: `data/gsc-key.json` |
| [PageSpeed Insights](#pagespeed-insights) | Free | Core Web Vitals without the small shared quota | `.env` |
| [SerpApi](#serpapi) | Free plan: 250 searches a month | Live Google positions for any site, competitor tracking, keyword difficulty | Settings tab or `.env` |
| [Open PageRank](#open-pagerank) | Free plan: 30,000 domains a month | Authority scores and linking-site counts | Settings tab or `.env` |
| [Bing Webmaster Tools](#bing-webmaster-tools) | Free | Bing keyword demand | Settings tab or `.env` |
| [Common Crawl](#common-crawl-link-graph) | Free, no key | Lists of linking sites, link gap | Nothing: a button in the app |
| [IndexNow](#indexnow) | Free, no sign-up | Instant submission of pages to Bing and others | Nothing: the app makes the key |
| [Ollama](#ollama) | Free, runs locally | AI meta-tag suggestions; a local AI visibility engine | Nothing, or `.env` to change the model |
| [Gemini](#gemini) | Needs billing switched on; free monthly allowance | AI visibility grounded in Google Search | Settings tab or `.env` |
| [Perplexity](#perplexity) | Paid per request | AI visibility on Perplexity | Settings tab or `.env` |
| [DataForSEO](#dataforseo) | Paid, pay as you go | Monthly Google search volumes and CPC | Settings tab or `.env` |
| [Email (SMTP)](#email-smtp) | Free with most mailboxes | Alert emails and client reports | `.env` |
| [Slack, Discord and other webhooks](#slack-discord-and-other-webhooks) | Free | Alerts and new-lead notifications | `.env` |

## Two ways to add a key

**In the app.** Open **Settings → Free data sources**, paste the key, and save. It takes effect immediately and is stored in `data/keys.json`. This works for SerpApi, Open PageRank, Bing, Gemini, Perplexity and DataForSEO.

**In `.env`.** Add the line shown in each section below and restart SiteGrade. A key in `.env` takes priority over one saved in the app. Use this on servers, where you want all secrets in one place.

Both places store keys as plain text on your disk. Neither `.env` nor `data/` is committed to git.

---

## Google Search Console

**Cost:** free. **Unlocks:** real positions, clicks and impressions for sites you own; the Search insights and Index status tabs; unlimited rank tracking for your own sites.

SiteGrade signs in to Google as a *service account*: a robot Google account that you create and then invite to your Search Console property, with read-only access.

1. Go to <https://console.cloud.google.com> and sign in. Create a project (any name, for example "SiteGrade"). No billing account is needed.
2. Open **APIs & Services → Library**, search for **Google Search Console API**, and press **Enable**.
3. Open **IAM & Admin → Service Accounts** and press **Create service account**. Give it a name and press **Done**. You can skip the optional role and access steps.
4. Click the new service account, open the **Keys** tab, and choose **Add key → Create new key → JSON**. A `.json` file downloads.
5. Move that file into SiteGrade's `data` folder and name it `gsc-key.json`:

   ```bash
   mkdir -p data
   mv ~/Downloads/your-project-1234abcd.json data/gsc-key.json
   chmod 600 data/gsc-key.json
   ```

   To keep it somewhere else, set `GSC_KEY_FILE=/full/path/to/key.json` in `.env`.
6. Copy the service account's email address. It looks like `sitegrade@your-project.iam.gserviceaccount.com` and is also the `client_email` value inside the file.
7. Open <https://search.google.com/search-console>, choose your property, then **Settings → Users and permissions → Add user**. Paste the email address, choose **Full** permission, and save. Repeat for each property you want data from.
8. Restart SiteGrade. **Settings** shows "Connected as" with the service account's address.

Notes:

- Both property types work: Domain properties and URL-prefix properties.
- Search Console data is usually two to three days behind.
- The Index status tab uses Google's URL Inspection service, which Google limits to 2,000 checks a day and 600 a minute per property.
- SiteGrade asks for read-only access. It cannot change anything in Search Console.
- The key file gives read access to your Search Console data. Treat it like a password. To revoke it, delete the key or the service account in Google Cloud, or remove the user in Search Console.

If the panel shows an error, it is the message Google returned. "User does not have sufficient permission" means step 7 has not been done for that property, or the address was mistyped.

## PageSpeed Insights

**Cost:** free. **Unlocks:** reliable Core Web Vitals tests. Without a key the tests still work, but they share a small anonymous quota and often fail with a "quota exceeded" message.

1. Go to <https://console.cloud.google.com> and pick a project (the one from the Search Console steps is fine).
2. Open **APIs & Services → Library**, search for **PageSpeed Insights API**, and press **Enable**.
3. Open **APIs & Services → Credentials** and choose **Create credentials → API key**.
4. Edit the key and, under **API restrictions**, restrict it to the PageSpeed Insights API.
5. Add it to `.env` and restart:

   ```ini
   PSI_API_KEY=AIza...
   ```

Google's own walkthrough is at <https://developers.google.com/speed/docs/insights/v5/get-started>.

## SerpApi

**Cost:** the free plan includes 250 searches a month. **Unlocks:** live Google positions for any site, including competitors; the keyword difficulty check; automatic competitor discovery on the Content tab.

1. Create an account at <https://serpapi.com> and confirm it.
2. Copy **Your Private API Key** from the dashboard.
3. Paste it into **Settings → Free data sources → SerpApi**, or add it to `.env`:

   ```ini
   SERPAPI_KEY=your-key
   SERPAPI_MONTHLY_LIMIT=250
   ```

Making 250 searches last:

- Checking one keyword costs one search.
- 60 keywords checked weekly, or 8 checked daily, fits inside 250 a month.
- SiteGrade counts every search and stops at `SERPAPI_MONTHLY_LIMIT`, so a free account is never pushed over its allowance. If you buy a larger plan, raise the limit in Settings.
- Track your own sites through Search Console instead. That costs no searches.

## Open PageRank

**Cost:** the free plan covers 30,000 domains a month. **Unlocks:** a 0–10 authority score and a linking-site count for any domain, on the Backlinks tab and in keyword difficulty.

1. Go to <https://www.keywordseverywhere.com/openpagerank> and create a free API key. Keys start with `opr_live_`.
2. Paste it into **Settings → Free data sources → Open PageRank**, or add it to `.env`:

   ```ini
   OPR_API_KEY=opr_live_...
   ```

Free keys are tied to one IP address. If SiteGrade runs on a home connection whose address changes, or you move it to another server, the key may stop working until you update it in your Open PageRank account.

## Bing Webmaster Tools

**Cost:** free. **Unlocks:** the **Add Bing demand** button on the Keywords tab: Bing impressions for a keyword over recent weeks, for the first 30 keywords in the list. It is the closest free substitute for search volume.

1. Sign in at <https://www.bing.com/webmasters> and add and verify at least one site.
2. Open **Settings** (the gear icon) **→ API access → API Key** and press **Generate**.
3. Paste it into **Settings → Free data sources → Bing**, or add it to `.env`:

   ```ini
   BING_WEBMASTER_KEY=your-key
   ```

Microsoft retired its older SOAP interface in 2026. SiteGrade uses the JSON interface, but this connection could not be confirmed against the live service. If Bing demand shows an error, find the current base address in [Microsoft's documentation](https://learn.microsoft.com/en-us/bingwebmaster/) and set it with `BING_API_BASE` in `.env`.

## Common Crawl link graph

**Cost:** free, with no account or key. **Unlocks:** lists of the sites that link to any domain, and the link gap against competitors.

[Common Crawl](https://commoncrawl.org) publishes an open map of which domains link to which. SiteGrade downloads it once and searches it locally.

1. Make sure the disk holding your `data` folder has about 15 GB free.
2. Open the **Backlinks** tab and press **Download the link graph**.
3. Wait. The download is about 13 GB. It resumes if interrupted.

What to expect:

- Links are domain-to-domain. There are no page-level links or anchor text.
- Each release is a few months old, and Common Crawl does not see the whole web.
- A lookup reads the whole graph once. Expect roughly 10 to 20 minutes for up to six domains.
- New releases come out a few times a year. Release names are listed at <https://commoncrawl.org/web-graphs>. The Backlinks tab lets you enter a newer release name.

## IndexNow

**Cost:** free, with no sign-up. **Unlocks:** telling Bing, Yandex and other participating search engines about new or changed pages straight away. Google does not use IndexNow.

IndexNow proves you control a site by finding a small text file on it.

1. Open the **Index status** tab, enter your site, and press **Set up IndexNow for this site**.
2. Press **Download key file**. You get a file named like `3f9a…c21e.txt`.
3. Upload that file to the root folder of your website so it opens at `https://your-site.com/3f9a…c21e.txt`.
4. Press **Check**. When SiteGrade finds the file, the **Submit to IndexNow** button switches on.
5. Paste the page addresses, one per line, and submit.

SiteGrade makes one key and reuses it for every site, so upload the same file to each site you want to submit.

## Ollama

**Cost:** free. It runs on your own computer. **Unlocks:** "Suggest with local AI" for titles and meta descriptions, and a local engine on the AI visibility tab.

1. Install Ollama from <https://ollama.com>.
2. Download a model: `ollama pull llama3.2`
3. Restart SiteGrade.

Optional settings in `.env`:

```ini
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=llama3.2
```

Nothing is sent outside your computer. Check every AI suggestion before you publish it.

## Gemini

**Cost:** creating a key is free, but the feature SiteGrade uses, Grounding with Google Search, is listed by Google as unavailable on the free tier for current Gemini 3 models. With billing switched on, Google's pricing page lists a free monthly allowance of grounded prompts and a charge per 1,000 search queries beyond it. Read <https://ai.google.dev/gemini-api/docs/pricing> before you turn it on. **Unlocks:** AI visibility with answers grounded in live Google Search and the sites they cite.

1. Go to <https://aistudio.google.com/apikey> and create an API key.
2. To use grounding, link a billing account to the key's Google Cloud project when AI Studio prompts you.
3. Paste the key into **Settings → Free data sources → Gemini**, or add it to `.env`:

   ```ini
   GEMINI_API_KEY=AIza...
   GEMINI_MODEL=gemini-3.6-flash
   ```

Each AI visibility run sends one request per prompt per engine. The run button shows the number before you press it.

Google replaces models regularly. If a run fails with a "model not found" error, pick a current model name from <https://ai.google.dev/gemini-api/docs/models> and set `GEMINI_MODEL`.

## Perplexity

**Cost:** paid, charged per request plus tokens. See <https://docs.perplexity.ai> for current prices. **Unlocks:** AI visibility on Perplexity, with the sites it cites.

1. Sign in at <https://www.perplexity.ai>, open the API settings, add a payment method and credit, and generate a key. Keys start with `pplx-`.
2. Paste it into **Settings → Free data sources → Perplexity**, or add it to `.env`:

   ```ini
   PERPLEXITY_API_KEY=pplx-...
   PERPLEXITY_MODEL=sonar
   ```

## DataForSEO

**Cost:** paid, pay as you go, with a minimum first deposit (50 US dollars when checked). **Unlocks:** the "Google volume" and CPC columns on the Keywords tab. One request covers up to 1,000 keywords.

1. Create an account at <https://dataforseo.com> and add credit.
2. In the dashboard, open **API Access**. Copy the **API login** and **API password**. These are different from the password you sign in with.
3. Paste both into **Settings → Free data sources → DataForSEO**, or add them to `.env`:

   ```ini
   DATAFORSEO_LOGIN=you@example.com
   DATAFORSEO_PASSWORD=your-api-password
   ```

SiteGrade only calls DataForSEO when you press **Add Google volumes** on the Keywords tab. The button shows how many keywords it will send.

## Email (SMTP)

**Unlocks:** monitoring alerts by email, and client reports sent on demand, weekly or monthly.

SiteGrade sends mail through any SMTP server. You give it one address in this form:

```
smtps://USERNAME:PASSWORD@SERVER:465        (encrypted from the start, port 465)
smtp://USERNAME:PASSWORD@SERVER:587         (upgrades to encryption, port 587)
```

Special characters in the username or password must be URL-encoded. The common one is `@`, written as `%40`.

```ini
SMTP_URL="smtps://you%40example.com:your-password@smtp.example.com:465"
SMTP_FROM="Your Agency <reports@example.com>"
ALERT_EMAIL=you@example.com
```

- `SMTP_URL` alone is enough for client reports.
- `ALERT_EMAIL` is where monitoring alerts go. Alerts are only emailed when both `SMTP_URL` and `ALERT_EMAIL` are set.
- `SMTP_FROM` is the sender shown on emails.

### Gmail

Gmail does not accept your normal password over SMTP. You need an app password, which requires 2-Step Verification.

1. Turn on 2-Step Verification at <https://myaccount.google.com/security>.
2. Go to <https://myaccount.google.com/apppasswords>, create an app password named "SiteGrade", and copy the 16 characters. Remove the spaces.
3. Add to `.env`:

   ```ini
   SMTP_URL="smtps://you%40gmail.com:abcdefghijklmnop@smtp.gmail.com:465"
   ALERT_EMAIL=you@gmail.com
   ```

Gmail limits how much mail you can send each day. For reports to many clients, use a transactional email service (Brevo, Mailgun, Postmark, Amazon SES and others all provide SMTP details) and a sender address on your own domain.

To test, open the **Clients** tab, create a client with your own email address, and press **Email the report now**.

## Slack, Discord and other webhooks

**Unlocks:** monitoring alerts in a chat channel, and a notification for each new lead.

```ini
ALERT_WEBHOOK=https://hooks.slack.com/services/...
LEAD_WEBHOOK=https://discord.com/api/webhooks/...
```

- **Slack:** create an incoming webhook for a channel (Slack's guide: <https://api.slack.com/messaging/webhooks>) and copy its address.
- **Discord:** in the channel, open **Edit channel → Integrations → Webhooks → New webhook** and copy the webhook URL.
- **Zapier, Make and others:** create a "catch webhook" trigger and use its address.

SiteGrade sends a JSON `POST` with the message in both a `text` field (Slack) and a `content` field (Discord). Lead webhooks also include a `lead` object with the email, name, page address, score and time.

## Checking what is connected

**Settings** lists every source with a connected or not-connected marker, and shows how many SerpApi searches are left this month.

## Removing a key

- Saved in the app: stop SiteGrade, open `data/keys.json` in a text editor, delete that key's entry, and start it again. (Leaving a field blank in Settings keeps the current key; pasting a new key replaces it.)
- In `.env`: delete the line and restart.
- Then revoke the key in the provider's dashboard if it may have been exposed.
