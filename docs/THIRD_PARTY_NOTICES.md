# Third-party notices

ModuleLens itself is MIT licensed (see `LICENSE`). Its own logo, banner, screenshots and fixtures are original to this project.

## Bundled in release archives

Each archive's `sbom.cdx.json` (CycloneDX) lists every bundled component with its license: the Rust crates compiled into the binary, the browser UI bundle (React and its dependencies), and the demo project's TypeScript and Vite with their dependencies. For `0.1.0` on macOS arm64 that is 135 components under permissive licenses (MIT, Apache-2.0, dual MIT/Apache-2.0, BSD-3-Clause, ISC, 0BSD, Unicode-3.0, BSL-1.0 alternatives). Packages under `share/modulelens/demo/node_modules` keep their own license files, for example TypeScript's `LICENSE.txt` and `ThirdPartyNoticeText.txt`.

## Included in the source

The inline GitHub mark in `packages/ui/CreatorCredit.tsx` comes from [Primer Octicons mark-github-16](https://github.com/primer/octicons/blob/main/icons/mark-github-16.svg), source blob `0e55a8ef2db1913cb35f81ae09ffdb58b5422319`. It identifies the creator's GitHub profile; no endorsement is implied.

MIT License

Copyright (c) 2026 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
