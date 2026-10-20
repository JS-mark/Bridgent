---
'@bridgent/core': minor
'@bridgent/cli': patch
---

#### withPolicy: local policy runtime

- `@bridgent/core` adds `withPolicy(tools, policy)`: a local, declarative policy layer enforced before a tool's `run` executes. Tool / source-kind selectors (deny overrides allow, AND-ed allowlists), `readOnly` mode, `maxTools` setup guard, `limits.rows` / `limits.outputBytes` ceilings over adapter-enforced hints, and `require.auditForWrites` / `require.previewTokenForWrites` for mutating surfaces. Rejected calls fail closed with the stable `BRIDGENT_POLICY_DENIED` JSON payload (`isError: true`); policy-dependent missing or unknown metadata fails closed.
- `bridgent inspect --probe` prints enforced policy rules as a separate block, distinct from advisory metadata warnings.
