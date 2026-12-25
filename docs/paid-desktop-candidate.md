# Commercial desktop build (staged candidate only)

Existing GitHub releases, Pages, Android/iOS, standalone learning download and the shared product catalogue retain their current unlocked settings. Do not change their published assets or tags. The current public release workflow is unchanged; this document does not approve any new publication.

For a **separate clean, disposable checkout** of the exact approved source, set the actual candidate release day (not the day the buyer opens the app). With no credentials other than the existing package-build prerequisites, stage a commercial desktop candidate:

```sh
# Use a new candidate version, never a published tag/version.
npm version <NEW_VERSION> --no-git-tag-version
export LZS_DESKTOP_LICENCE_MODE=paid-candidate
node scripts/licence-build-mode.mjs --paid-candidate YYYY-MM-DD
npm run build
npx vitest run test/paidBuild.test.ts
# After the existing helper/native prerequisites, test the actual desktop entry point:
npx playwright test -c e2e/playwright.config.ts e2e/lizenz.spec.ts
# For the current OS, use the normal dist:mac / dist:win / dist:linux command.
# These still use --publish never and require the normal signing and package gates.
```

`LZS_DESKTOP_LICENCE_MODE=paid-candidate` is a build-only check, not a runtime unlock. The embedded marker is shared by the renderer and bridge; ordinary builds reject a mismatch; packaging checks the renderer manifest. The staging command refuses the present GitHub Actions environment. Do not commit the generated marker or stage a public tag. Dispose of the checkout after the candidate run. Test mode never uses production private keys or accepts test keys in distribution.

The Free tier is unchanged (RTSP/RTMP and waveform, parade, vectorscope, histogram). Pro only opens with a genuine offline Ed25519 license for this product and a covered release date. Environment and URL/localStorage preview switches cannot disable an official candidate. A covered installed version is perpetual even after the update period; signed update metadata and manual verified downloads retain the release-day cutoff. There is no new background update or retroactive change to already installed legacy versions. A future transition to a public paid-capable build requires an explicit customer-facing release note that Pro features now need a licence file, and no forced replacement of any existing build. A new customer must be able to reinstall their covered version before sale opens.

Before approval to deliver, verify the real licence service (#23) issues the matching production key and product identifier, an actual production-signed licence unlocks the candidate via desktop licence import, invalid/wrong-product/uncovered files stay Free, and regular native package/signing plus update and reinstall tests pass on the target OS. Do not activate checkout, publish binaries, enable a paid-release workflow or modify existing customers' licences as part of this preparation. The distributed code is offline licence enforcement, not a claim of tamper-proof DRM; the production private key remains on the licence service.

The paid candidate explicitly rejects the public GitHub update/reinstall channel before any fetch, including for a valid licence and an expired or missing licence. Legacy releases retain their original public updater. A verified protected server-to-desktop update/reinstall integration is still needed before launch. The fail-closed dialog is not a working private updater.
