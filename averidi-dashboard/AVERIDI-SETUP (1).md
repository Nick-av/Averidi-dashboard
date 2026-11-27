# Averidi Dashboard: how to run and review

## 1. Start the app (GitHub Codespaces, recommended)

1. Upload this project to the GitHub repository and open it in a **Codespace** (Code > Codespaces > Create).
2. In the Codespace terminal run:

   ```sh
   nvm install 22 && nvm use 22
   npm run averidi:start
   ```

   The first run prepares the database and builds the app. This takes a few minutes. Later runs are faster.
3. When the terminal shows **"Averidi Dashboard: https://...-3000.app.github.dev/dashboard/app/signup"**, open that link.
   (In the Codespace **Ports** tab, port 3000 should be set to **Private**.)
4. **Create an account.** If no email provider is set up, the verification link is **printed in the terminal**. Open it, then sign in.

   **To send real verification emails through Resend:** add two Codespaces secrets (GitHub > Settings > Codespaces > Secrets, give the repo access), then restart the Codespace and run `npm run averidi:start` again:
   - `DASHBOARD_EMAIL_API_KEY`: your Resend API key (starts with `re_`)
   - `DASHBOARD_EMAIL_FROM`: the sender, for example `Averidi <no-reply@averidi.com>` (the domain must be verified in Resend)

   The start message then says "Email: sent through Resend". If something is wrong it says why.
5. Enter a business name and you are in Studio.

To stop: press **Ctrl+C** in the terminal. Your data stays for next time.

Running on your own computer instead: Node 22, Docker and openssl are needed. Run `npm run averidi:start` and open https://localhost:3000/dashboard/app/signup (accept the browser's local certificate warning once).

## 2. Create dashboards

Click **+ New dashboard** (top right) and choose one of the four types.

**Sales**
1. Choose a CSV or Excel file > **Upload and prepare Sales dashboard**.
2. The app fills in the setup automatically. The **"We set this up for you"** box lists every choice it made (currency, date format, discounts and so on). Change any of them under **Review saved business answers**.
3. Click **Create dashboard with available results**.

**Marketing, Finance, Operations**
1. Choose a file, or pick data you already added (including Google Sheets or Shopify data).
2. Click **Upload and create dashboard** (or **Create dashboard**). That's it.
3. Column names don't have to match exactly. The app recognises common names, for example:
   - Marketing: Spend / Amount spent / Cost, Impressions, Clicks, Conversions / Purchases, Revenue / Conversion value, Channel, Campaign
   - Finance: Sales / Revenue, COGS / Cost of sales, Expenses, Profit, Discounts, Segment, Product, Country
   - Operations: Quantity / Orders / Units, Lead time, Shipping time, Shipping cost, Manufacturing cost, Defect rate, Stock level, Supplier, Carrier, Location
4. Every card shows how it was calculated. Open **How these numbers are calculated** at the bottom for the full list, and which metrics are missing from the file.
5. Use **Period** and **Filter by** to narrow the data. Picking a period compares it with the previous period of the same length.
6. **Customise** lets you hide cards, change their order, choose what the breakdown groups by and the share chart style. **Download CSV** exports the numbers.

Rows marked refunded, cancelled or pending in a status column are not counted. The dashboard says how many were left out.

## 3. Connect Google Sheets

### One-time Google Cloud setup (in the Google account that owns the app)

1. Go to https://console.cloud.google.com and create a project (for example "Averidi Dashboard").
2. **APIs & Services > Library**: enable **Google Sheets API**.
3. **OAuth consent screen**: External, app name "Averidi", add the scope `https://www.googleapis.com/auth/spreadsheets.readonly`. Keep it in **Testing** and add the Google accounts that will test it under **Test users**.
4. **Credentials > Create credentials > OAuth client ID > Web application.** Under **Authorized redirect URIs** add the address printed by `npm run averidi:start`, for example:
   - Codespaces: `https://YOUR-CODESPACE-NAME-3000.app.github.dev/dashboard/app/api/connectors/callback`
   - Local: `https://localhost:3000/dashboard/app/api/connectors/callback`
5. Copy the **Client ID** and **Client Secret**.

### Turn it on in the app

```sh
npm run averidi:google-sheets      # paste the Client ID and Client Secret when asked
npm run averidi:start              # restart
```

The start message now says **"Google Sheets: enabled"** and shows the exact redirect URI to register.
(Codespaces secrets `DASHBOARD_CONNECTOR_GOOGLE_SHEETS_CLIENT_ID` and `DASHBOARD_CONNECTOR_GOOGLE_SHEETS_CLIENT_SECRET` also work.)

### Use it

1. In Studio, under the file picker, click **Connect a Google Sheet** (or go to More tools and settings > Data connections).
2. Paste the sheet link, give it a name, **Create connection**.
3. Click **Connect** and sign in with Google (read-only access).
4. Click **Refresh data** to import the rows.
5. Back in Studio: **Sales performance > Use previously uploaded data**, pick the sheet, **Prepare this data for Sales**.

## 4. Connect Shopify

### One-time Shopify setup (in the Averidi Shopify Partner account)

1. Go to https://dev.shopify.com/dashboard and sign in with the Partner account.
2. **Create a test store:** Stores > **Create store** (development store). Tick the option to add test data if offered, or add a few test orders.
3. **Create the app:** Apps > **Create app**, name it "Averidi".
4. In the app's **Versions** page, create a version with:
   - **App URL:** `https://averidi.com` (any page is fine for now)
   - **Embed app in Shopify admin:** off
   - **Scopes:** `read_orders`
   - **Redirect URLs:** the address printed by `npm run averidi:start`, for example `https://YOUR-CODESPACE-NAME-3000.app.github.dev/dashboard/app/api/connectors/callback`
   Then **Release** the version.
5. Open the app's **Settings** and copy the **Client ID** and **Client secret**.

### Turn it on in the app

```sh
npm run averidi:shopify      # paste the Client ID and Client secret when asked
npm run averidi:start        # restart
```

The start message now says **"Shopify: enabled"**.
(Codespaces secrets `DASHBOARD_CONNECTOR_SHOPIFY_CLIENT_ID` and `DASHBOARD_CONNECTOR_SHOPIFY_CLIENT_SECRET` also work.)

### Use it

1. More tools and settings > **Connections**, choose **Shopify**.
2. Enter the store address (for example `averidi-test` or `averidi-test.myshopify.com`), give it a name, **Create connection**.
3. Click **Connect**, approve the app in Shopify, then click **Refresh data** to import orders.
4. Back in Studio: **Sales performance > Use previously uploaded data**, pick the Shopify data, **Prepare this data for Sales**.

What is imported: one row per order line (order number, date, payment status, product, variant, SKU, vendor, quantity and line amount after line discounts, before tax and shipping). No customer details are read, so profit, customer and region charts show "Not in data" for Shopify.

**The test store needs orders.** A new development store has none, and the connection will say "No orders were found in this store yet". In Shopify admin: **Orders > Create order**, add products, then **Collect payment > Mark as paid**. Add 5 to 10 orders on different products, then click **Refresh data**.

Shopify only shares the last 60 days of orders unless the app is later approved for full order history.

## What changed in this delivery

- **Four dashboard types:** Sales, Marketing, Finance and Operations. Marketing, Finance and Operations are created in one click from any file, with the same design as Sales.
- **Automatic setup:** no upfront questions. Currency, date order and number format are detected; common settings are applied and shown, and can be edited.
- **Sales works with less data:** trend and top products work without profit; ID or reference columns are never used for charts; large totals fit their cards.
- **Google Sheets and Shopify connections:** Shopify imports order lines with products and quantities; connection problems are explained in plain English.
- **Averidi branding and a simpler menu:** Dashboards, Data, Connections, Reports, Alerts, + New dashboard, and one Settings menu (expert tools under Advanced).
- **One-command start** (`npm run averidi:start`) for Codespaces and local review, with Resend email or links in the terminal.

Not included in this delivery: other connectors, linking to averidi.com accounts, going live on the averidi.com domain, AI analyst.

## What changed in the number-accuracy fixes (Marketing, Finance, Operations)

- **Revenue** is never taken from a Net Income, Profit, Earnings or Margin column. Those feed Profit only. If a file has no revenue column, Revenue is left out instead of showing a wrong number.
- **Total rows** ("Total", "Grand total", "North total", a blank-label sum row, or a row that equals the rows above it) are left out, and a note says how many.
- **Rates** such as defect rate are weighted by volume (the Quantity or Orders column). If the file has no volume column, the dashboard says the rate is a plain average.
- **Percent scale** is read correctly for "2.5%", "0.5%", 2.5 and 0.025. If a rate could be read two ways, a note says which way was used.
- **Plan, budget and target columns** are never mixed into actual numbers. If a file only has a Budget column, it is used for Spend but marked as a fallback.
- **Currencies** are never added together. When a file has more than one (from a Currency column or from symbols like $ and EUR), the dashboard shows one currency at a time with a Currency filter, plus a "Totals by currency" table.
- **Ambiguous dates** such as 03/04/2026 are checked. Any date like 25/03/2026 settles the whole file. If rows are in date order, that is used. If it is still unclear, the dashboard asks "day first or month first?" and saves the answer.

Run the tests for this part with: `node --import tsx --test tests/auto-dashboards.test.ts`
