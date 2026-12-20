# Area sources (#68)

Which outside sources could feed the area heads-ups (#65), the trip (#66) and the final answer (#98), and what each one was checked for before use.

**Round one uses none of them live.** Every heads-up, road advisory and feed in the app is sample data from `web/sample.js` and is marked "Sample" on screen. A source moves from this table into the app only after a teammate has confirmed the cells marked "Not confirmed".

**Cost rule, enforced in code:** a source marked `cost: 'paid'` in the allow-list (`sampleSources` in `web/sample.js`) stays off until `budgetAlert: true` is set for it. The test is "a paid source stays off until a budget alert is set for it" in `web/advice.test.mjs`. The flag is a local switch, not proof: it doesn't show that any alarm exists. It is set only after D has created an AWS Budgets alert, or the provider's own spending alert, and checked that it fires. Until then no page or write-up claims a live cost alarm.

Checked on 20 Dec 2026. "Not confirmed" means the public pages didn't say. It doesn't mean no.

| Source | Signal | Licence and reuse | Caching and redistribution | Delhi coverage | Latency | Outages | Quota | Cost | Round one |
|---|---|---|---|---|---|---|---|---|---|
| Delhi Traffic Police advisories ([trafficupdates.delhipolice.gov.in](https://trafficupdates.delhipolice.gov.in/)) | Road closures and diversions | Not confirmed. #100's handoff asks to confirm reuse terms and a reliable intake method first | Not confirmed | Delhi | Published as issued; no feed found | Not confirmed | No API found; a reviewer records each bulletin (#100) | Free to read | Not used. Sample road advisory only |
| IMD ([mausam.imd.gov.in](https://mausam.imd.gov.in/responsive/apis.php), [API reference](https://api.imd.gov.in/)) | District warnings and nowcasts (fog, cold, rain) | Under IMD's terms and conditions (not found publicly); government data sharing follows NDSAP 2012 | Not confirmed | District-wise warnings include Delhi | Nowcasts are issued for hours ahead; exact update interval not confirmed | Not confirmed | API access needs IP whitelisting ([request form](https://city.imd.gov.in/citywx/api_request.php)) | Not confirmed | Not used. Sample fog and cold alerts |
| CPCB air quality via data.gov.in ([resource](https://data.gov.in/resource/real-time-air-quality-index-various-locations)) | Hourly air quality (PM2.5, PM10, NO2 and others) per station | Open government data; check the portal's terms before redistribution | Not confirmed | Delhi stations included | Hourly | Not confirmed | Needs a free data.gov.in API key; official rate limit not found | Free | Not used |
| TomTom Traffic Incidents ([pricing](https://developer.tomtom.com/pricing), [API](https://docs.tomtom.com/traffic-api/)) | Congestion and incidents on roads | Commercial licence | Per TomTom's terms; not confirmed for this use | Not confirmed for India; needs a route-level test | Live | Not confirmed | Free allowance stated as 2,500 non-tile requests a day on one page and differently in newer docs. Not settled | Paid beyond the free allowance (incidents listed at $0.75 per 1,000 non-tile requests) | Not used. Would need `cost: 'paid'` and a budget alert |
| NewsAPI ([pricing](https://newsapi.org/pricing)) | News headlines | Free Developer plan is for development only, not staging or production | Not confirmed | Indian sources included; not checked for Delhi locality | 24 hours late on the free plan; real time only on paid plans | Not confirmed | 100 requests a day on the free plan | Business plan about $449 a month for real-time articles | Not used. Unsuitable: too late for a morning decision |
| Amazon Location, CalculateRoutes ([API](https://docs.aws.amazon.com/location/latest/APIReference/API_CalculateRoutes.html)) | Opt-in driving route, to check an advisory against the trip (#100's handoff) | AWS terms | Not confirmed | India routing not confirmed | Per request | AWS service health | Per account limits | Paid per request | Not used. The app matches roads the parent types, on the device (#66) |

## How each signal must arrive

Whatever the source, a signal reaches the parent only in this shape. That is the v2 contract in #100 (`contracts/v2/traffic.json`, `signals.json`), and `web/travel.js` and `web/advice.js` check it:

- issuer, issue time, verification time, refresh time and expiry;
- the area or road, and the direction for travel;
- a reference, and a source link.

Without an issuer, time or expiry it isn't shown. Past its refresh time it asks for a fresh check. Once expired it's gone. A failed, late or retracted feed is named, and never read as "all clear".
