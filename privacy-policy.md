# Privacy Policy

**Backyard Weather – PWS**
Last updated: December 20, 2026

## Overview

Backyard Weather – PWS ("the app") is designed with your privacy in mind. We collect as little as possible, and everything we do hold is listed on this page.

## Data We Do Not Collect

We do not collect, store, or transmit:
- Personal information (name, email, address)
- Location data
- Usage analytics or crash reports
- Advertising identifiers, or any identifier shared with other companies

## Data Our Servers Hold

- **Weather station history** – observations from the stations you view are stored in our cloud archive so history and records survive reinstalling the app and are available across your devices. Weather readings are not personal information, and airport and tide station data is public.
- **An anonymous device identifier** – a random value created by the app so your station history can belong to you before you sign in. It is not Apple's device ID, is not shared with anyone, and identifies nothing but your archive.
- **Your Apple account identifier** – if you use Sign in with Apple, so your history follows you between devices. We never receive your name or email unless you choose to share them with Apple.
- **Personal station API keys** – only when you enable background alerts for that station. See *Background Alerts* below.

## Data Stored on Your Device

All data is stored locally on your device or within Apple's infrastructure:

- **Weather Underground / WeatherLink API Keys** – entered by you and stored locally on your device. They are used to fetch weather data from those services. They are not sent to us, with one exception you control: see *Background Alerts* below.
- **Weather Data** – fetched directly from Weather Underground's API and stored locally on your device for display in the app and widgets.
- **App Settings** – your preferences (units, display options, etc.) are stored locally on your device.

## Background Alerts

If you turn on an alert for a **personal weather station** (Weather Underground or WeatherLink), that station's API key is stored on our servers so we can check its conditions while the app is closed. Without this, alerts can only be evaluated while you have the app open, because only your own key can read your station.

- This applies **only to personal stations**. Alerts for airport (METAR) and tide (NOAA) stations need nothing from you — those sources are public.
- The key is encrypted with a dedicated encryption key that only the alert service can use, and every use of it is logged.
- There is no way to read a stored key back out of our service. It can be replaced or deleted, never retrieved.
- **Turning off the last alert for that station deletes it.** Pausing the station, removing it from the Alerts screen, or deleting the alert all have the same effect. Stored keys also expire automatically if you stop using the app.

If you would rather we never hold your API key, do not enable alerts on a personal station. Every other feature of the app works without it.

## Third-Party Services

The app communicates with the following services to retrieve weather data:

- **Weather Underground (The Weather Company)** – personal station observations, under their [Privacy Policy](https://www.wunderground.com/privacy-policy).
- **Davis WeatherLink** – Davis station observations, under Davis Instruments' own terms.
- **NOAA** and **Iowa State University Mesonet** – public airport and tide gauge observations and historical archives.

## The Web Version

The web version at [backyard-weather.com/app](https://backyard-weather.com/app/) has no account and no server of its own holding your data. Your stations, settings and Weather Underground API key are kept in your browser's local storage on that device; clearing your browser data, or "Reset" in its Settings, removes them.

Your browser fetches weather directly from the services it shows, so each sees an ordinary web request from you:

- **National Weather Service** (api.weather.gov) – airport readings, forecasts, and station lookups by location.
- **NOAA** – the Applied Climate Information System for daily history and records, and Tides & Currents for tide gauges.
- **Weather Underground** – personal station readings, sent with the API key you enter, to Weather Underground only.
- **Photon** (photon.komoot.io), an OpenStreetMap search service – the place name you type when adding a station.
- **Esri** map tiles and the **cdnjs** copy of the Leaflet map library, on the Map tab.
- Our own small service, for airport temperatures around the map, which receives only the map area in view.

"Use My Location" asks your browser's permission. Your position goes only to the National Weather Service, to find the stations near you; it isn't stored, and it isn't sent to us.

## Subscriptions and Payments

The "Supporter" subscription is processed entirely by Apple through the App Store. We do not receive or store any payment or financial information. Apple's privacy policy governs all payment data: [https://www.apple.com/legal/privacy/](https://www.apple.com/legal/privacy/)

## Apple Frameworks

The app uses standard Apple frameworks (WidgetKit, WatchKit, StoreKit) that may collect anonymized diagnostic data as governed by Apple's privacy policy. We have no access to this data.

## Children's Privacy

The app does not collect any information from children under 13.

## Deleting Your Data

You can delete a station's stored history from the app at any time. Turning off background alerts for a personal station deletes its stored API key. If you would like everything associated with your account removed, email us and we'll do it.

## Changes to This Policy

We may update this privacy policy from time to time. Any changes will be posted at this URL with an updated date.

## Contact

If you have any questions about this privacy policy, please contact:

sasupport10@gmail.com
