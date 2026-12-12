# The simulator

- Teams trade **against each other** in the simulator and move the bid/ask.
- The MCP and the API hit the **simulator, not IOL's real engine**.
- **Every MCP tool and API endpoint works in the simulator**, including the operational ones (`place_order`, etc.).

## Account setup (one IOL account per team)

1. Give the organizers the IOL **client ID** or **comitente account number**.
2. If no one has an account, open one with the QR on the slides.
3. The organizers enable that account for the simulator.

## Trading hours (checked live, M0-B9)

- **The simulator does not follow real BCBA hours.** Today is Saturday 2026-12-12 and `get_asset_quote GGAL BCBA t1` returned a fresh quote at 14:53 ART with a live book (5 bids / 5 asks), last trade at the same second.
- `get_intraday_prices GGAL BCBA` for today shows continuous synthetic trades every few seconds from 12:49 ART (first trade seen) up to the moment of the check. No gaps, no lunch pause.
- No data for 2026-12-11 (Friday): the simulator seems to start fresh on hack day.
- **Open question: 17:30.** No documented closing time anywhere in the organizers' docs, and a live check can't see the future, so we can't prove orders still work at 17:30. Last confirmed: quoting at 14:53 ART. Not confirmed with a mentor.
- **Action:** ask a mentor "does the simulator stay open past 17:00 and 18:00, and until when?". Meanwhile, before the demo, re-run `get_asset_quote` + `validate_order` at 17:00 and 17:20 to confirm, and keep a recorded run of the demo as fallback.
