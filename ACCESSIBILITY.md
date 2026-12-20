# Rarebox accessibility statement

Rarebox is a web app for card collectors and vendors. We want people to be able to find a card, manage a shelf or Master Set, compare a trade, and use Booth without relying on a mouse, color alone, or card artwork.

## Our goal

We use [WCAG 2.2 Level AA](https://www.w3.org/TR/WCAG22/) as a guide. Rarebox has not had a complete accessibility audit and does not claim conformance. For changes to interactive screens, our review priorities are keyboard access, visible focus, descriptive control names, understandable status and error messages, mobile reflow, and nonvisual alternatives to chart and image information.

## Environments and known gaps

Rarebox is intended for modern desktop and mobile browsers. We have exercised key flows in Chromium at desktop and mobile viewport sizes. That does not substitute for testing on a physical phone or with assistive technology. Screen reader compatibility, including VoiceOver on iPhone, has not been systematically verified; results may vary by browser and input method.

Current priorities:

- Verify that keyboard and screen reader users can preview, mark, and add a card from a Master Set, and that focus returns to the triggering card after a preview closes.
- Keep the active control in place while shelf price history loads, and restore the user's place when they go back to a shelf. See the [mobile usability audit](https://github.com/novaoc/rarebox/issues/109).
- Make information in price charts and card artwork available as text where it is needed to complete a task.

## Report a barrier

[Open an accessibility issue](https://github.com/novaoc/rarebox/issues/new?title=Accessibility%3A%20). Tell us what you were trying to do, what prevented it, and the page or feature involved. If you're comfortable, include your browser, device, input method, or assistive technology. A screenshot or recording is optional. Please remove names, collection details, and any private links before posting. No diagnosis or personal information is required.

If the issue tracker itself is a barrier, reach out to a [Rarebox maintainer](https://github.com/novaoc) through a channel you can use.

We prioritize barriers that block core tasks and update this statement as testing and fixes progress.

Last updated: December 20, 2026.
