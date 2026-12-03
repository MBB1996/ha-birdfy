# Birdfy for Home Assistant

[![HACS Default](https://img.shields.io/badge/HACS-Default-41BDF5.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=adkulik&repository=ha-birdfy&category=integration)
[![GitHub release](https://img.shields.io/github/v/release/adkulik/ha-birdfy)](https://github.com/adkulik/ha-birdfy/releases)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/adkulik)

A Home Assistant integration for **Birdfy** bird feeder cameras (made by Netvue).
It brings **bird visits** into Home Assistant: which species visited, when, a
photo, a daily count, and a **live view** of the camera.

> **Status: early test version (0.9), tested on a Birdfy Feeder 2 Pro.** The Birdfy cloud API is not public; this
> integration uses what the community has reverse-engineered. It has not yet been
> confirmed on every Birdfy model.

## What you get

For each camera on the account:

| Entity | What it shows |
|---|---|
| `event.<camera>_bird_visit` | Fires on every new bird visit. Attributes: `species` (main species), `species_en` (English name), `species_list`, `bird_count`, `confidence`, `candidates` (other possible species), `visit_time`, `event_id`, `video` / `video_url` (the visit's clip, see [Visit videos](#visit-videos)). Use it as an automation trigger. |
| `sensor.<camera>_last_visitor` | Species of the last visit (same attributes as the event) |
| `sensor.<camera>_last_visit` | Time of the last visit |
| `sensor.<camera>_visits_today` | Bird visits today, with a per-species breakdown in the `species` attribute (resets at midnight) |
| `sensor.<camera>_motion_events_today` | All motion events today, birds or not (disabled by default) |
| `image.<camera>_last_visit_photo` | Photo of the last bird visit |
| `camera.<camera>_live_view` | Live view (main lens). Its still image is the last visit photo |
| `camera.<camera>_live_view_second_lens` | Live view of the second lens. Created for known dual-lens models (Feeder 2 Pro); for models not yet known it is created disabled, so enable it if your camera has two lenses |
| `sensor.<camera>_battery` | Battery level (%) |
| `binary_sensor.<camera>_charging` | On while the battery is charging (e.g. from the solar panel) |
| `binary_sensor.<camera>_low_battery` | On when the camera reports low battery |
| `sensor.<camera>_battery_temperature` | Battery temperature (diagnostic) |
| `sensor.<camera>_battery_voltage` | Battery voltage (diagnostic, disabled by default) |
| `sensor.<camera>_wi_fi_signal` | Wi-Fi signal strength in dBm (diagnostic, disabled by default) |
| `binary_sensor.<camera>_cloud_connection` | Whether the camera is connected to the Birdfy cloud (diagnostic) |

A **visit** is a motion event in which Birdfy's AI recognised at least one bird.
Motion events without a bird (wind, a squirrel, a cat) do not count as visits.

## How it works

- The integration polls the Birdfy cloud (every 60 s by default, adjustable in
  the integration options). A visit shows up in Home Assistant with that much delay.
- Species names come from Birdfy's own AI recognition, which may need an active
  Birdfy subscription. Birdfy sends them in English; the integration shows
  them in your language (see [Species names](#species-names)).
- The photo of the latest visit is downloaded once and kept in memory only;
  its temporary download link is not stored or logged.
- Visits that happened before the integration started do not fire events.
- The battery and Wi-Fi status come from the camera's status record in the
  Birdfy cloud (on AWS IoT), read every 15 minutes. Reading it does not wake the
  camera, so it does not drain the battery.
- Birdfy serves its API under two domains (`nvts.co` and `netvue.co`). If one
  stops resolving, the integration switches to the other automatically.

## Visit videos

Birdfy records a short clip of every visit. The integration does not download
clips; it fetches a fresh, short-lived link from Birdfy only when you play one.

- **Media browser:** Media → **Birdfy** lists the recent visits of each camera
  (up to 50); click one to play it.
- **`video` attribute** (`media-source://…`): play it on a media player, e.g.
  `media_player.play_media` with `media_content_id: "{{ state_attr('sensor.feeder_last_visitor', 'video') }}"`
  and `media_content_type: video/mp4`.
- **`video_url` attribute** (`/api/birdfy_connect/video/…`): a Home Assistant link
  (login required) that redirects to the clip, handy for mobile notifications.

Only visits from the last poll (the latest 100 motion events) and from today can
be played.

## Species names

Birdfy names the species in English. The integration translates them with the
[IOC World Bird List](https://www.worldbirdnames.org/) multilingual names, which
cover every bird species of the world in 40+ languages, including German,
French, Spanish, Italian, Dutch, Polish, Czech, Swedish, Japanese and Chinese.

- By default the names follow the Home Assistant language. To pick another one,
  open the integration → **Configure** → **Language of species names**. Choose
  **English** to keep Birdfy's own names.
- The English name is always kept in the `species_en` attribute, so automations
  can rely on it whatever the language.
- If a name can't be matched (Birdfy sometimes uses short or regional names), it
  stays in English. Spotted one? Please
  [open an issue](https://github.com/adkulik/ha-birdfy/issues) with the English name.

## Live view

The camera entities use Home Assistant's built-in WebRTC support, so any camera
card (or the more-info dialog) shows the live picture, also in the Home
Assistant app. The video goes from the Birdfy relay server straight to your
browser; Home Assistant only passes the connection setup through, so it does no
video processing. The camera wakes up only while you are watching, and a live
session is closed after 10 minutes to save the battery.

**Some cameras stream over Agora instead of the Birdfy relay** (for example the
original Birdfy Feeder). Home Assistant's own player can't play Agora, so for
those the camera entity shows the last visit photo, and live view works in the
**Birdfy live card** instead (experimental):

```yaml
type: custom:birdfy-live-card
entity: camera.feeder_live_view
# audio: true   # optional: also play the camera's sound
```

The card comes with the integration (no separate install). It shows the last
visit photo with a play button; on play it uses Home Assistant's stream for
relay cameras, and for Agora cameras it joins the Agora channel in your browser
with the [Agora Web SDK](https://www.npmjs.com/package/agora-rtc-sdk-ng) (MIT,
loaded from jsDelivr only when needed), like the Birdfy web app does. The card
works for relay cameras too, so you can use it for any Birdfy camera.

### Supported models

| Model | Product code | Visits, photos, videos, battery | Live view |
|---|---|---|---|
| Birdfy Feeder 2 Pro (dual lens) | `N11` | ✅ | ✅ both lenses, built-in player and card |
| Birdfy Feeder (original) | `O32` | ✅ | 🧪 Birdfy live card (Agora, experimental) |
| Birdfy Feeder Bamboo Mini | `O01` | Visits, photos, videos, battery and Wi-Fi | Experimental Addx live card |
| Other models | | ✅ most likely | Try the card; please report in [issue #3](https://github.com/adkulik/ha-birdfy/issues/3) |

You'll find your product code in the integration's diagnostics (`productCode`).

### Birdfy Feeder Bamboo Mini (VicoHome / Addx)

The Birdfy Feeder Bamboo Mini (product code `O01`, model `NI-8411`) uses a different cloud backend for device status and live streaming.

The integration automatically exchanges the existing Netvue session for a VicoHome token. No additional account configuration or manually supplied access token is required.

#### Supported features

- Bird detection, visits and visit photos
- Battery percentage
- Wi-Fi signal strength (dBm)
- Cloud connection status
- WebRTC live streaming through the VicoHome backend
- Optional automatic stream reconnection
- Live status indicator
- Optional playback card for recorded bird visits

#### Live view

Add the following custom card to your Home Assistant dashboard:

```yaml
type: custom:birdfy-addx-live-card
entity: camera.feeder_live_view
audio: false
resolution: "auto"
viewer_type: "netvue_web_sdk"
repeat_ice: false
max_bundle: false
auto_reconnect: true
keep_running_when_hidden: false
show_preview: false
```

Replace `camera.feeder_live_view` with your actual camera entity ID.

##### Configuration options

| Option | Example value | Description |
| --- | --- | --- |
| `entity` | `camera.feeder_live_view` | Camera entity ID |
| `audio` | `false` | Enable or disable camera audio playback |
| `resolution` | `"auto"` | Requested streaming resolution |
| `viewer_type` | `"netvue_web_sdk"` | VicoHome viewer identifier |
| `repeat_ice` | `false` | Experimental periodic ICE candidate transmission |
| `max_bundle` | `false` | Use a shared WebRTC transport for media and data |
| `auto_reconnect` | `true` | Automatically reconnect after a stream interruption |
| `keep_running_when_hidden` | `false` | Keep the stream running when the browser tab is hidden |
| `show_preview` | `false` | Display the latest visit photo when the stream is stopped |

##### Live status indicator

The live card distinguishes between the following states:

- **LIVE** – Live video is being played.
- **NOT LIVE** – The live stream is stopped.
- **CONNECTING** – The connection is being established.
- **INTERRUPTED** – The connection has been interrupted.

When stopped, the card displays a neutral placeholder with the recommended configuration.

Set `show_preview: true` to display the latest visit photo instead. The photo is explicitly labelled as a recorded image rather than a live stream.

> [!NOTE]
> When `auto_reconnect` is enabled, the card automatically attempts to establish a new connection if the stream is interrupted. Pressing the Stop button terminates the stream and cancels automatic reconnection.

> [!WARNING]
> Continuous streaming, automatic reconnection and background playback may significantly increase battery consumption. Server-side streaming limits and browser background restrictions may still apply.

#### Latest recorded visit

The optional visit card displays the latest bird visit photo and provides access to the corresponding recorded video.

Add the following card to your dashboard:

```yaml
type: custom:birdfy-addx-visit-card
entity: sensor.feeder_last_visitor
photo_entity: image.feeder_last_visit_photo
```

Replace both example entity IDs with the corresponding entities from your Home Assistant installation.

The card provides:

- Latest bird visit photo
- Detected bird species
- Visit timestamp
- Recorded video playback
- Native video playback controls
- Automatic updates when a new bird visit is detected
- Fresh media URL resolution when playback is requested

#### Combined dashboard example

Both cards can be combined into a single vertical stack:

```yaml
type: vertical-stack
cards:
  - type: heading
    heading: Birdfy Live View
    heading_style: title
    icon: mdi:video

  - type: custom:birdfy-addx-live-card
    entity: camera.feeder_live_view
    audio: false
    resolution: "auto"
    viewer_type: "netvue_web_sdk"
    repeat_ice: false
    max_bundle: false
    auto_reconnect: true
    keep_running_when_hidden: false
    show_preview: false

  - type: heading
    heading: Latest Bird Visit
    heading_style: title
    icon: mdi:bird

  - type: custom:birdfy-addx-visit-card
    entity: sensor.feeder_last_visitor
    photo_entity: image.feeder_last_visit_photo
```

#### Tested environment

| Component | Version / Model |
| --- | --- |
| Device | Birdfy Feeder Bamboo Mini |
| Product code | `O01` |
| Display model | `NI-8411` |
| Hardware model | `CG625-BD2-8411` |
| Device firmware | `1.10.5` |
| Home Assistant Core | `2026.11.3` |
| Home Assistant OS | `18.4` |
| Integration baseline | `v0.9.0` |
| Cloud region | `eu-central-1` |
| Browser | Microsoft Edge / Chromium |

#### Current limitations

- The implementation is experimental and has been tested on the Birdfy Feeder Bamboo Mini in the European cloud region.
- Live streaming is currently restricted to Home Assistant administrators.
- Charging and low battery status are not yet mapped.
- Battery temperature is not provided by the observed VicoHome device status endpoint.
- Native Home Assistant camera playback is not yet supported for this backend. Use the dedicated Addx live card instead.
- Long-duration streaming and automatic reconnection require further validation.
- The latest recorded visit card requires further validation.
- Further testing on other browsers, cloud regions, shared accounts and Addx-based camera models is required.

#### Technical implementation

The Bamboo Mini uses the VicoHome/Addx backend instead of the standard AWS IoT device status and Netvue relay streaming implementation.

The integration uses the following API endpoints:

| Endpoint | Purpose |
| --- | --- |
| `/addx/token/v2` | Netvue-to-VicoHome authentication token exchange |
| `/device/selectsingledevice` | Device information and status retrieval |
| `/device/getWebrtcTicket` | WebRTC streaming ticket retrieval |

Live streaming uses WebSocket signalling, dynamically retrieved TURN credentials, SDP negotiation, trickle ICE and a WebRTC data channel.

The implementation also applies H.264 SDP compatibility filtering to match the codec profiles and packetisation modes observed in the official Birdfy web application.

Existing Netvue relay and Agora streaming implementations are preserved.

#### Credits

The Addx streaming implementation was developed using anonymised protocol observations from the official Birdfy web application, practical testing on the Birdfy Feeder Bamboo Mini and community research.

Related projects:

- [VicoCam](https://github.com/eddieb999-sudo/vicocam)

Related issue:

- [#9 – Birdfy Feeder Bamboo Mini support](https://github.com/adkulik/ha-birdfy/issues/9)

## Security and privacy

- Use a **separate Birdfy account** that the camera is shared with, not your main
  account. Logging in from Home Assistant may log the mobile app out of the same account.
- The password itself is **not stored**: the Birdfy login only needs an MD5 hash
  of it, so only that hash is saved in the config entry. (MD5 is what the Birdfy
  service requires; treat the hash as sensitive anyway.)
- Session tokens are kept in memory only and are never logged.
- Diagnostics downloads redact email, serial numbers, IDs and URLs.

## Installation (HACS)

[![Open your Home Assistant instance and open this repository in HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=adkulik&repository=ha-birdfy&category=integration)

Birdfy is in the HACS default catalog, so you don't need to add anything by hand:

1. Open HACS and search for **Birdfy** (or click the button above). Two
   integrations share the name — pick the one by **adkulik** (`adkulik/ha-birdfy`).
2. Download it, then restart Home Assistant.
3. Settings → Devices & services → **Add integration** → **Birdfy**, and sign in, or click:

[![Open your Home Assistant instance and start setting up Birdfy.](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=birdfy_connect)

**If Birdfy doesn't show up in the search** (e.g. HACS hasn't refreshed its
catalog yet), add it as a custom repository instead: HACS → ⋮ → **Custom
repositories** → add `https://github.com/adkulik/ha-birdfy`, type
**Integration**, then continue from step 2.

**Upgrading from 0.5.x or earlier:** from 0.6.0 the integration's domain is
`birdfy_connect` (it was `birdfy`, which clashed with another integration in HACS).
Home Assistant treats it as a new integration, so: delete the Birdfy entry under
Settings → Devices & services, update in HACS and restart, delete the old
`custom_components/birdfy` folder if it is still there, then add **Birdfy** again
and sign in. Entity IDs come from the camera and entity names, so they normally
stay the same.

## Example automation

```yaml
triggers:
  - trigger: state
    entity_id: event.feeder_bird_visit
actions:
  - action: notify.mobile_app_iphone
    data:
      message: "{{ state_attr('event.feeder_bird_visit', 'species') or 'A bird' }} is at the feeder"
      data:
        image: /api/image_proxy/image.feeder_last_visit_photo
        # Long-press the notification to play the clip:
        video: "{{ state_attr('event.feeder_bird_visit', 'video_url') }}"
```

Low battery reminder:

```yaml
triggers:
  - trigger: numeric_state
    entity_id: sensor.feeder_battery
    below: 20
actions:
  - action: notify.mobile_app_iphone
    data:
      message: "The bird feeder camera battery is at {{ states('sensor.feeder_battery') }}%"
```

## Troubleshooting

If something does not work on your model, enable debug logging for
`custom_components.birdfy_connect`, and download the diagnostics from the integration page.
Open an issue with both (they contain no passwords or tokens).

## Support

This integration is free and will stay free. If you find it useful, you can support further development:

<a href="https://buymeacoffee.com/adkulik"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Recurring support is available through [GitHub Sponsors](https://github.com/sponsors/adkulik).

## Credits

The cloud protocol details come from community reverse-engineering work, in
particular [aubreybailey/birdfy](https://github.com/aubreybailey/birdfy) and
[sebsst/birdfy-rtsp](https://github.com/sebsst/birdfy-rtsp). This integration is
an independent implementation.

Species names: Gill F, D Donsker & P Rasmussen (Eds), IOC World Bird List,
multilingual version compiled by Peter Kovalik —
[worldbirdnames.org](https://www.worldbirdnames.org/), licensed under a
Creative Commons Attribution (CC BY) licence.

Not affiliated with Birdfy or Netvue.

