# 0005 · Software licensing as an architecture constraint

## The idea

A licence is a **contract-like constraint on your design**, as real as a database choice. It decides which libraries you can link, how you may ship, and where you can publish. Treat it as part of the architecture, and check it in review as you do dependency versions.

### Permissive and copyleft

- **Permissive** (MIT, BSD, Apache-2.0, ISC): do almost anything if you keep the notice. Easy to combine with anything.
- **Copyleft** (GPL, LGPL, AGPL, MPL): you may use and modify freely, but if you *distribute* a work based on the code, recipients must get the same freedoms and the source. The strength varies: MPL applies per file, LGPL to the library but not the program that links it, GPL to the whole combined program, AGPL adds the network case below.

An analogy: permissive code is a public library book you may photocopy. Copyleft is a book whose rule is "if you hand out copies, you must hand out the right to copy too".

### Distribution versus network use

The GPL's obligations start when you *convey* (hand a copy to someone). Running GPL software on your own server for users to use is not conveying, so a web service built on GPL code needs no source release. That is the "SaaS loophole". **AGPL section 13** closes it: if you modify the program and users interact with it over a network, you must offer them the source. Kingside is AGPL for this reason (ADR 0003). The same app is therefore affected two ways: the hosted web app triggers section 13, and the iOS/Android/desktop apps trigger ordinary distribution rules.

### Additional permissions and exceptions

The copyright holder is not bound by their own licence. They may also *grant more*, by writing an exception. GPLv3 section 7 formalises this as "additional permissions", with two limits: you can only grant on code you own, and downstream may remove the permission. Famous examples: the GCC Runtime Library Exception (lets you compile proprietary programs with GCC), the Classpath Exception (Java), and Nextcloud's App Store exception for iOS.

To grant an exception on code, you need the rights to do so. That is why projects ask contributors to sign a **CLA** (assign or broadly license their rights) or to sign off a **DCO** (certify they have the right to submit, under the project's licence terms). Kingside proposes DCO plus an inbound exception clause (ADR 0005).

### How licence choice shapes the system

- **Dependencies:** an AGPL app can include MIT/Apache/GPL-3.0 code, but not GPL-2.0-only code (a known incompatibility). That is why #80 adds a CI licence check.
- **Distribution channels:** app-store terms can add "further restrictions" that clash with copyleft. VLC was pulled from the iOS App Store in 2011 after one contributor complained; GNU Go was removed after the FSF's 2010 case.
- **Architecture:** running a GPL tool as a separate process or a network call is a different legal shape from linking it into your binary. This is part of why "which engine, where, how" is a licensing question as well as a performance one.

## Where Kingside uses it

- [ADR 0003](../adr/0003-license-agpl.md): the AGPL and the dependency policy.
- [ADR 0005](../adr/0005-app-store-distribution.md): how to ship AGPL code, with GPL Stockfish inside, on the App Store.
- #263 (source links and notices) and #80 (licence check) implement the day-to-day compliance.

## Further reading

- [GNU AGPLv3 text](https://www.gnu.org/licenses/agpl-3.0.html), especially sections 7, 10 and 13.
- [FSF: GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html).
- [Nextcloud iOS App Store exception](https://github.com/nextcloud/ios/blob/master/COPYING.iOS), a real, short example.
- [Developer Certificate of Origin](https://developercertificate.org/).
