# NDR BEAUTY — Project Status

## Project
- Persian RTL cosmetics store, NDR BEAUTY branding.
- Stack: React 19, Vite, Cloudflare Workers, D1.
- Currency: Toman, integer-only calculations.
- Repository: `ndrxy/ndr-beauty`.

## Environments
- Production: `main` branch and existing `ndr-beauty` Worker.
- Staging: `staging` branch, `ndr-beauty-staging` Worker, separate D1 database.
- Production Worker and production branch have not been changed by this staging work.

## Implemented on staging
- [x] Responsive Persian RTL storefront structure and NDR BEAUTY palette.
- [x] Product listing, search and category filters backed by D1.
- [x] Customer registration, login, secure session cookies and account order history.
- [x] Admin login and protected dashboard.
- [x] Product create, price/stock/image edit and soft-hide APIs.
- [x] Admin bulk CSV import for supplier catalogues (50 rows per request, duplicate detection, WooCommerce-compatible columns).
- [x] Imported catalogue items remain hidden with zero selling price until the store owner sets retail prices.
- [x] Dashboard metrics, customer overview and order management.
- [x] Store settings for shipping cost, bank details and support contact.
- [x] Checkout creates orders using server-calculated product prices.
- [x] Inventory is reserved exactly once when an admin approves a payment receipt; cancellation restores reserved stock.
- [x] Product purchase cost and pre-discount price can be entered and edited in admin.
- [x] Order items snapshot purchase cost at checkout; historical cost changes do not rewrite old orders.
- [x] Dashboard shows gross product margin and flags order quantities missing purchase-cost data.
- [x] Password change endpoint and UI.
- [x] One-time admin bootstrap endpoint and setup page.
- [x] D1 schema and initial migration.
- [x] Staging CI workflow: tests, Vite build and artifact upload.
- [x] Latest CI run passed Worker/application tests and Vite build (run 50502342031, commit a1b3cc669825b1e7458191523873bbd8732a6014).
- [x] Latest Worker backend version was deployed to staging after that successful run.

## Deployment and security state
- [x] Latest staging Worker API version deployed directly through Cloudflare after CI validation.
- [x] Staging D1 database schema is present.
- [ ] Static storefront assets are not yet deployed to the staging Worker; the CI build artifact is ready, but automated deployment is skipped because the GitHub repository secret is absent.
- [ ] GitHub Actions secret `CLOUDFLARE_API_TOKEN` is missing; the deploy step currently skips rather than failing.
- [ ] Cloudflare Worker secret `ADMIN_SETUP_KEY` is not configured; first admin setup remains disabled.
- [ ] No admin account has been created in staging D1 yet; verified staging D1 currently has zero users, zero products, zero orders, and no store settings.
- [x] Customer payment receipt upload with MIME signature checks and size limits.
- [x] Private admin-only receipt image endpoint and manual approve/reject review UI.
- [x] Approved receipts mark orders as paid and reserve stock; fulfillment transitions are validated server-side.
- [x] Manual paid/payment-review status changes are blocked; receipt approval is the payment confirmation path.
- [x] Admins cannot manually mark orders as paid or payment-reviewed through the status selector/API.
- [x] Cancelling an order also closes any pending receipt review.
- [x] Duplicate pending receipts per order are blocked.
- [ ] No production deployment has been performed.

## Safety rules
- Never store passwords or API tokens in source code or GitHub.
- Never expose payment receipts publicly.
- Never auto-approve payments.
- Never deduct inventory twice.
- Never deploy unverified changes to Production.
- Avoid paid Cloudflare resources unless explicitly approved.

## Remaining work
1. Add the Cloudflare API token as a GitHub repository secret to enable automated staging asset deployment; CI now emits an explicit warning when this is missing.
2. Set the Worker secret `ADMIN_SETUP_KEY`, then create the first admin through `/ahoraxy/setup`.
3. Finish staging deployment and verify the full checkout and admin flow in a browser.
4. Import and verify the full product catalogue and images from the supplier catalogue; no unverified products or prices have been seeded.
5. Verify the complete staging website in a browser before considering Production.
