# ARCTERYX | NEXT-GEN HOST — Pre-Launch Checklist

Do not deploy or accept live customer payments until every box below is checked.

- [ ] `MOCK_API` is set to `false` (or unset) in production environment variables
- [ ] `NODE_ENV` is set to `production`
- [ ] No `"[TODO"` text remains anywhere in the site, data, or legal drafts:
  - PowerShell:
    ```powershell
    Get-ChildItem -Recurse -File | Where-Object { $_.FullName -notmatch '\\(node_modules|\.git|reference)\\' } | Select-String -Pattern '\[TODO'
    ```
  - POSIX / ripgrep:
    ```bash
    rg -n '\[TODO' --glob '!node_modules/**' --glob '!.git/**' --glob '!reference/**'
    ```
- [ ] No placeholder prices remain (`"placeholder": true` removed or set to `false` in `data/plans.json` and `data/addons.json`, and startup logs show zero placeholder-price warnings)
- [ ] All secrets (`JWT_SECRET`, SMTP credentials, API keys) are rotated, and no `.env` file is present in any zip archive or git commit
- [ ] All legal pages in `public/legal/` have been reviewed by the owner and `legalReviewed` in `data/settings.json` is set deliberately to `true`
- [ ] Support email (`email`) and Discord invite link (`discordUrl`) in `data/settings.json` are real, tested, and active
- [ ] All plan and add-on prices are confirmed by hand in both currencies (`NPR` and `INR`)
- [ ] Trademark check for `"ARCTERYX | NEXT-GEN HOST"` and business registration checks are completed
