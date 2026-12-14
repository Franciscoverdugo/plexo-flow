# Contributing / Cómo contribuir

Thanks for helping. / Gracias por ayudar.

1. **Open an issue first** for anything bigger than a typo, so we agree on the approach.
2. Fork, create a branch, keep the change focused.
3. Run the checks before opening a pull request:
   ```sh
   DJANGO_SETTINGS_MODULE=config.settings.test .venv/bin/python -m pytest -q backend
   (cd frontend && npx tsc --noEmit && npm run build)
   ```
4. Test UI changes on a phone, a tablet and a desktop width: the tool is used on the shop floor.
5. **Never commit real data**: no customer names, no real company documents, no secrets. Example data must be clearly fictional.
6. By contributing you agree that your contribution is licensed under the AGPL-3.0.

Language: the UI is Spanish and English; code comments are mostly Spanish. Issues and PRs are welcome in either language.
