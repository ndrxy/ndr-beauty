
# NDR BEAUTY — Project Status

## Project Overview
- Project: NDR BEAUTY
- Type: Persian RTL cosmetics e-commerce store
- Repository: ndrxy/ndr-beauty
- Stack: React, Vite, JavaScript, Cloudflare Workers, D1
- Language: Persian (fa-IR)
- Currency: Toman (integer values only)

## Environments
- Production branch: main
- Staging branch: staging
- Production and staging must use separate Workers and D1 databases.

## Current Status
- [x] GitHub repository created
- [x] main branch exists
- [x] staging branch created
- [ ] Project source code created
- [ ] Cloudflare GitHub connection completed
- [ ] Production Worker configured
- [ ] Staging Worker configured
- [ ] D1 databases created
- [ ] CI tests configured
- [ ] Security tests passed

## Important Rules
- Never claim a test or deployment succeeded without verification.
- Never expose secrets in source code or GitHub.
- Never use floating-point values for money.
- Never deploy unfinished code to production.
- Test changes in staging before production.
- Keep customer payment receipts private.
- Payment receipts must never automatically approve orders.

## Next Steps
1. Create the project architecture and source files.
2. Configure Cloudflare Workers Builds.
3. Create separate staging and production resources.
4. Implement database schema and API.
5. Build the storefront and admin dashboard.
6. Run tests and security checks.
7. Deploy to staging, verify, then deploy to production.
