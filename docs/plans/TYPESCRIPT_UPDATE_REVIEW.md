# TypeScript frontend update review

Keep the frontend checker on TypeScript 7 while the real resolver fixture stays on the supported TypeScript 5.9.3. Dependabot upgraded both and made real CLI contract tests fail because the adapter explicitly rejects TypeScript 7. Verify frontend compilation and supported resolver behavior independently.

Verified: pnpm check and all 14 browser journeys pass with frontend TypeScript 7.0.2 and resolver fixture TypeScript 5.9.3.
