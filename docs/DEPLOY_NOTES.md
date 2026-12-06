# Deployment Notes

- **Temporary Domain (`siteUrl` / `SITE_ORIGIN`)**: `https://amd.watermelonmc.fun` in `data/settings.json` (`siteUrl`) and `.env` (`SITE_ORIGIN`) is a temporary domain for staging/early setup and **must be changed** to the final production domain before public launch.
- **Search Indexing (`indexing`)**: `data/settings.json` currently has `"indexing": false` so search engines do not index the temporary domain (`noindex, nofollow`, `Disallow: /` in `robots.txt`, empty `sitemap.xml`). Set `"indexing": true` and re-run `npm run sitemap` when launching on the final domain.
- **Business Hours (`businessHours`)**: Currently empty (`""`) in `data/settings.json`. Fill it in before launch so business hours appear on Contact, Features, and footer.
- **Process Count**: Run exactly ONE Node process. The edit lock is in-process.
