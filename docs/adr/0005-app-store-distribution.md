# 5. Distributing AGPL code through the app stores

- Status: Proposed
- Date: 2026-11-28

> This is engineering research, not legal advice. Every claim about what a licence "means" below is our reading of public texts. A lawyer experienced in open-source licensing must review it before any store submission (see [Legal review](#legal-review)).

## Context

Kingside is AGPL-3.0 ([ADR 0003](0003-license-agpl.md)) and ships a Capacitor iOS and Android app with native Stockfish (GPL-3.0) inside it ([ARCHITECTURE](../ARCHITECTURE.md), issues #284 and #287). Before we invest in the iOS pipeline (#9) we need to know whether an AGPL app that bundles GPL code can be on the Apple App Store, and what we should do now while it is cheap. This record answers issue #312.

### The conflict

- **GPL side.** AGPL/GPLv3 section 10: "You may not impose any further restrictions on the exercise of the rights granted or affirmed under this License." (GPLv2 section 6 says the same.) Section 6 adds an "Installation Information" duty for object code conveyed in a "User Product".
- **Apple side.** App Store downloads are licensed under Apple's [Standard EULA](https://www.apple.com/legal/internet-services/itunes/dev/stdeula/) unless the developer supplies a custom EULA. The Standard EULA says "You may not transfer, redistribute or sublicense the Licensed Application" and forbids copying, modifying or creating derivative works, with one carve-out "to the extent as may be permitted by the licensing terms governing use of any open-sourced components included with the Licensed Application". Apple also applies its "Usage Rules" (device limits, among others).
- **The FSF's view.** In 2010 the FSF opened a compliance case against Apple over GNU Go and said the App Store terms conflict with GPLv2 section 6; see [More about the App Store GPL enforcement](https://www.fsf.org/blogs/licensing/more-about-the-app-store-gpl-enforcement). The FSF said Apple removed GNU Go after the case was announced.
- **VLC, January 2011.** Apple removed VLC for iOS after a VLC contributor, Rémi Denis-Courmont, sent a copyright complaint. He spoke for himself; VideoLAN's chair disagreed that GPLv2 was incompatible ([Engadget](https://www.engadget.com/2011-01-09-the-gpl-the-app-store-and-you.html), [Engadget on the removal](https://www.engadget.com/2011-01-08-vlc-app-removed-from-app-store.html)). VideoLAN returned in July 2013 with a rewritten iOS app under MPLv2 (and GPLv2), saying MPLv2 is compatible with App Store distribution ([The Next Web](https://thenextweb.com/news/vlc-for-ios-will-return-to-the-app-store-on-july-19-full-re-write-open-source-licensed-under-mplv2-and-gplv2)).

The takeaway is that the risk is not that Apple polices GPL. It is that **any copyright holder of any GPL code in the app can complain**, and Apple then removes the app. The risk is about who holds copyright in what we ship.

### What others actually do (checked against their repositories on 2026-11-28)

| App | Licence | App Store | Exception or other handling |
| --- | --- | --- | --- |
| [Lichess Mobile](https://github.com/lichess-org/mobile) | GPL-3.0-or-later ([COPYING.md](https://github.com/lichess-org/mobile/blob/main/COPYING.md)) | Yes, [listed](https://apps.apple.com/us/app/lichess/id1662361230), mentions Stockfish locally | None found in `COPYING.md` or `README.md`. Stockfish comes through the [`multistockfish`](https://pub.dev/packages/multistockfish) plugin (Stockfish 19 and Fairy-Stockfish) compiled into the app. |
| [Signal iOS](https://github.com/signalapp/Signal-iOS) | AGPL-3.0 (README) | Yes, [linked from its README](https://apps.apple.com/app/id874139669) | None found. Signal owns its code and has historically required no exception. |
| [Nextcloud iOS](https://github.com/nextcloud/ios) | GPL-3.0 "with Apple app store exception" | Yes | [`COPYING.iOS`](https://github.com/nextcloud/ios/blob/master/COPYING.iOS): the holders "have committed not to pursue any license violation that results solely from the conflict" with the App Store terms. No CLA; copyright stays with contributors. |
| [VLC iOS](https://github.com/videolan/vlc-ios) | MPLv2 (relicensed for the App Store, 2013) | Yes | Changed licence instead of adding an exception. |
| [Wikipedia iOS](https://github.com/wikimedia/wikipedia-ios) | MIT | Yes | Not a copyleft example. We checked: it is not GPL. |

Not verified: whether Lichess has legal advice or an informal understanding with Stockfish's authors. We found no public statement. The sections below treat Lichess as evidence of common practice, not as a legal precedent. We also did not review Google Play's developer agreement line by line. Lichess ships on Google Play and F-Droid, and we found no GPL-specific conflict reported, but this belongs on the lawyer's list. F-Droid builds from source and has no EULA layer.

### The mechanism: additional permissions

[GPLv3 section 7](https://www.gnu.org/licenses/gpl-3.0.html#section7) (identical in AGPLv3) lets the copyright holder add "additional permissions" that make "exceptions from one or more of its conditions". Two limits matter:

1. You may add permissions only for material you hold, or can give, copyright permission for ("You may place additional permissions on material, added by you to a covered work, for which you have (or can give) appropriate copyright permission"). We cannot grant anything on Stockfish, chessground or shakmaty.
2. Anyone conveying a copy "may at your option remove any additional permissions". The exception is a convenience for downstream, never an obligation.

Nextcloud's text is a covenant not to sue rather than a formal section 7 permission. Both achieve the same practical effect for the holders who sign up to them: those holders will not object. A formal permission has the advantage of travelling with the licence text into forks.

### Our code, by owner

| Component | Licence | Who can grant an exception |
| --- | --- | --- |
| Kingside source (apps, packages, services) | AGPL-3.0 | Us, as long as every contributor has agreed to the exception |
| Stockfish (native and WASM) | GPL-3.0 | The Stockfish developers (many copyright holders, see their AUTHORS file) |
| chessground, shakmaty | GPL-3.0 | Their authors |
| Permissive dependencies (MIT, BSD, Apache-2.0, MPL-2.0) | permissive | No exception needed; their terms have no "further restrictions" clause that Apple's terms break |

Note that WASM does not help. A WASM Stockfish inside the Capacitor webview is still shipped inside the IPA, so it is still "conveying" Stockfish.

## Options considered

**A. Add an App Store exception to our own licence now (additional permission or covenant).** Cheap, standard, used by Nextcloud. Removes our own complaint risk and tells downstream forkers they can use the App Store. Does nothing for third-party code.

**B. Dual licence our own code (AGPL plus a proprietary store licence).** Strongest for our own code and would also allow a paid proprietary build. Requires owning or having a relicensing right over every contribution, so it needs a CLA (assignment or broad licence). It does not cover Stockfish either. It also weakens the "stays open" promise of ADR 0003 and puts friction on contributors.

**C. Skip the public App Store: TestFlight or AltStore only.** Removes the legal question but also most of the audience, and TestFlight is still Apple distribution, so the legal question is the same with a smaller exposure. We did not research alternative marketplaces in the EU; that needs separate verification.

**D. Android and desktop first; iOS later.** No conflicting store terms found for Google Play or F-Droid (see above). Direct-download desktop builds (DMG, MSI, AppImage) have no store EULA. The Mac App Store uses Apple's same EULA family, so treat it like iOS.

**E. Handle Stockfish.** The sub-options:

1. Ship Stockfish in the iOS app and accept the same risk Lichess accepts (common practice, no known complaint). Provide the source offer and notices (#263).
2. Ask the Stockfish developers for a written statement like Nextcloud's covenant. There is no single owner, so a full grant is unlikely; a project-level statement of non-objection may be possible and costs one email.
3. Run the engine server-side or use the device's cloud analysis on iOS only. Avoids distributing Stockfish in the IPA but costs offline play and server money.
4. Let users supply their own UCI engine (#145). It does not remove Stockfish from the default experience, so it is a complement, not a fix.

## Decision

We propose, pending the lawyer's review:

1. **Adopt option A now** while there is a single human copyright holder (to be confirmed with `git shortlog -sne` and any contributors who join before the PR merges). Add the exception text below as a new file `LICENSE-EXCEPTIONS`, and reference it from `README.md` and `CONTRIBUTING.md`.
2. **Use DCO plus an inbound exception grant, not a CLA, for now.** Contributors keep their copyright and agree their contribution is licensed AGPL-3.0-or-later *with the exception*. That is what lets us keep distributing on the App Store as the contributor base grows, without assignment. Revisit a CLA only if we later want a proprietary dual licence (option B).
3. **Treat Stockfish with E1 and E2.** Ship it as Lichess does, document the risk, and ask the Stockfish team for a non-objection statement. Do not pursue E3.
4. **Do not start the App Store submission work (signing, review) until the lawyer has signed off.** Signing off is a blocker for M6, and not for building the Capacitor app, TestFlight dev builds or Android work.
5. **Keep Android, desktop direct download and web fully independent of this decision.**

### Proposed text, `LICENSE-EXCEPTIONS` (new file; LICENSE is not changed)

```text
Kingside App Store Exception

As an additional permission under section 7 of the GNU Affero General
Public License, version 3, the copyright holders of Kingside give you
permission to convey object code of this Program, and of works based on
it, through Apple's App Store and Mac App Store, and through similar
application distribution services, even if the terms of service of such
a service would otherwise be a further restriction under section 10 of
that License, provided that you comply with the License in all other
respects, including its requirements to provide the Corresponding Source
and the text of the License.

This permission applies only to material whose copyright is held by the
Kingside contributors. It does not apply to, and gives no rights in,
third-party components such as Stockfish, chessground or shakmaty,
which remain under their own licences. As described in section 7, you
may remove this permission from your copy of the Program.
```

### Proposed changes to `CONTRIBUTING.md` (exact text)

Replace the licence sentence in "Data and licensing" with:

```text
All contributions are licensed under AGPL-3.0-or-later with the Kingside App Store Exception (see LICENSE and LICENSE-EXCEPTIONS). You keep your copyright. New dependencies must be compatible with the AGPL (see ADR 0003).
```

Add a new section "Developer Certificate of Origin":

```text
Every commit must carry a Signed-off-by line (git commit -s), certifying the
Developer Certificate of Origin 1.1 (https://developercertificate.org/) and
that you agree to license the contribution as described above.
```

## Legal review

Questions for the lawyer (propose widening issue #269, which already covers pre-launch legal review, or opening a sibling issue):

1. Is the section 7 permission better than Nextcloud's covenant for our case, and is our wording valid under the law of the jurisdictions we sell in?
2. Does Apple's Standard EULA (or a custom EULA that says "AGPL applies") satisfy section 10 once our exception is in place? Does Apple's separate Usage Rules and Apple Media Services terms matter for a free or paid app?
3. GPLv3 section 6 "Installation Information" on iOS: is an app downloaded from the store conveyed "in, with, or specifically for use in" a User Product when the device is not sold in the same transaction? We read it as no, but locked-down iOS is exactly the case section 6 targets.
4. Stockfish: what is the real exposure from shipping it unmodified in an iOS binary with no grant from its copyright holders, and is a non-objection statement from the project useful?
5. If we later sell the app, is a paid AGPL binary compatible with section 10's "no license fee" (we believe charging for a copy is allowed, but the lawyer should confirm for the store model)?

Sign-off is **not yet obtained**. It is a blocker for M6 store submission (and flagged on #312).

## Consequences

- Our own code gets a documented, standard path to the App Store. Forks benefit too.
- The risk we cannot remove is third-party copyright holders (Stockfish, chessground, shakmaty). We reduce it with source offers and notices (#263), a non-objection request, and not removing licence text, but a complaint by one holder could still get a build pulled, as VLC's was in 2011.
- Contributors must sign off commits, and must accept the exception. We need a DCO check (a GitHub app or workflow) so it is enforced. This slightly raises the bar for drive-by contributions.
- Choosing no CLA keeps contributors' copyright, but it means we can never ship a proprietary-licensed build of the combined code without asking everyone. If a paid proprietary tier ever matters, revisit option B early, because it gets harder with every contributor.
- If a holder of an existing contribution refuses the exception, we would have to remove or rewrite their code before shipping on the App Store.

## Follow-ups

- New issue: enforce DCO sign-off in CI and update `CONTRIBUTING.md`.
- New issue: add `LICENSE-EXCEPTIONS` and `NOTICE`; extend #263 so `THIRD_PARTY_NOTICES` and the in-app source page also cover the exception text.
- Email the Stockfish developers for a non-objection statement (E2); record the answer here.
- Extend #269 (or open a sibling) with the lawyer questions above, scheduled before the M6 store submission.
- Update this ADR to Accepted or Superseded after the review.
