# Datasheet: D-CODE-PSF (Python standard library source)

- **Source:** the `.py` files of the Python 3.14 standard library already installed on this Mac. Nothing was downloaded. `site-packages` (third-party code under other licences) is excluded.
- **Licence:** PSF License Agreement (`LICENSE.txt` in the stdlib folder), which is permissive.
- **Size:** 752 files and 12.8 MB, split by a hash of each file path: 612 train, 66 validation, 74 test files (2.98 M / 0.29 M / 0.39 M tokens with our tokenizer).
- **Persons:** none. Public source code.
- **Risk:** files are not filtered by date. Recent standard-library code may include LLM-assisted contributions, which would conflict with rule 2. I judge the share to be small, but it is not measured. Date filtering needs the git history, which would be a download.
- **Shortfall:** this is about 0.4% of the 0.68 B tokens planned for Tier M. The planned main corpus (D-CODE-PRE) would need a download and your permission.
