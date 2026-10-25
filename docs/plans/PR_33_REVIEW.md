# PR #33 review follow-up — 25 October 2026

Acceptance: a clean checkout runs documentation tests before Cargo creates target;
packaged README links resolve without a clone; policy does not advertise an
unverified intake. The link-test fixture now uses an owned OS temporary directory,
so the actual failed fresh-checkout ENOENT is removed. Packaging includes linked
docs/assets/policies and extracted smoke validates README targets.

Security copy explicitly records HTTP404/unverified intake, removes the unsupported
seven-day promise, and directs the issue selector to the policy status. Public
launch remains blocked until the owner verifies private receipt. No contact or
publication is invented. Run pnpm check, check:ui, package, smoke:package and
check:security; record actual outcomes in the PR.
