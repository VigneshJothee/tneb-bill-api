# TNEB Bill API

Returns a TNEB / TNPDCL electricity bill as JSON. Fetches the e-Invoice PDF directly from
`tnebnet.org` — no CAPTCHA, no subscription, no third-party provider.

## Run

Needs Node 20.12 or newer.

1. `npm install`
2. Copy `.env.example` to `.env` and set `API_KEY` (at least 16 characters).
3. `npm start`

The server listens on `http://127.0.0.1:8095` by default.

## API

### `GET /health`

No authentication. Returns `{ "ok": true, "provider": "tneb" }`.

### `POST /v1/bills/fetch`

Header `x-api-key` required.

**Request body:**

```json
{
  "serviceNumber": "05232001562",
  "mobile": "8270525420",
  "billMonth": "122026",
  "refresh": false
}
```

| Field | Required | Description |
|---|---|---|
| `serviceNumber` | Yes | TNEB consumer number, 9–13 digits (spaces/hyphens stripped) |
| `mobile` | Yes | Registered mobile number, 10 digits (leading +91 stripped) |
| `billMonth` | No | `MMYYYY` format. Defaults to current month; falls back to previous month if current has no bill |
| `refresh` | No | `true` to bypass the in-memory cache |

**Response (200):**

```json
{
  "status": "due",
  "serviceNumber": "05232001562",
  "customerName": "M.JOTHEESWARI",
  "amountDue": 3910,
  "currency": "INR",
  "billDate": "2026-12-23",
  "dueDate": "2027-01-12",
  "billNumber": "L450261289740106",
  "billPeriod": "22/10/2026 - 23/12/2026",
  "extra": {
    "tariff": "LA1A",
    "sanctionedLoad": "4.0 KW",
    "meterNumber": "6527284",
    "phase": "3 phase",
    "finalReading": "19862.0",
    "initialReading": "19153.0",
    "unitsConsumed": "709.0",
    "section": "GANDHIGRAM",
    "circle": "DINDIGUL",
    "billingCycle": "Bi-Monthly",
    "energyCharges": "4762.70",
    "govtSubsidy": "-852.65",
    "supplyType": "Regular"
  },
  "provider": "tneb",
  "fetchedAt": "2026-12-24T19:00:04.435Z",
  "cached": false
}
```

`status` is `due` or `no_bill_due`. Dates are `yyyy-mm-dd`. `extra` holds additional fields
extracted from the invoice PDF (meter readings, tariff, charges breakdown, etc.).

**Errors:**

```json
{ "error": { "code": "invalid_request", "message": "Enter Valid Consumer No." } }
```

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `invalid_request` | Invalid consumer number, mobile, or input format |
| 401 | `unauthorized` | Missing or wrong `x-api-key` header |
| 404 | `bill_not_found` | No invoice found for the given consumer number and bill month |
| 502 | `provider_error` | TNEB returned an unexpected response |
| 503 | `provider_unavailable` | Could not reach TNEB servers |

## How it works

1. Opens a session on `tnebnet.org/awp/einvoice` (captures `JSESSIONID` cookie and `ViewState`)
2. POSTs the consumer number, mobile, and bill month to download the e-Invoice PDF
3. Parses the PDF text to extract bill fields into structured JSON
4. Caches the result in memory for `CACHE_HOURS` (default 12)

## Bill generation monitor

Set `HA_WEBHOOK_URL`, `TNEB_CONSUMER_NO`, and `TNEB_MOBILE` in `.env` to enable the built-in
cron monitor. It checks for a new bill every 30 minutes on the 19th–26th of each month. When a
bill appears, it POSTs the full bill JSON to your Home Assistant webhook:

```json
{
  "event": "tneb_bill_generated",
  "bill": { "status": "due", "amountDue": 3910, "unitsConsumed": "709.0", ... },
  "billMonth": "122026",
  "detectedAt": "2026-12-23T14:30:00.000Z"
}
```

Override the schedule with `MONITOR_SCHEDULE` (cron expression).

## Home Assistant setup

Ready-to-use HA config files are in the `ha/` folder.

**1. REST sensor** — add `ha/configuration.yaml` contents to your HA `configuration.yaml`. Replace
`TNEB_API_HOST` with your Docker host IP and `YOUR_API_KEY` with your API key. This creates:

| Sensor | Description |
|---|---|
| `sensor.tneb_bill_status` | `due` / `no_bill_due` with all bill data as attributes |
| `sensor.tneb_amount_due` | Amount in INR |
| `sensor.tneb_due_date` | Payment due date |
| `sensor.tneb_units_consumed` | kWh consumed (from EB meter) |
| `sensor.tneb_energy_charges` | Energy charges before subsidy |
| `sensor.tneb_govt_subsidy` | Government subsidy amount |
| `sensor.tneb_cost_per_unit` | Effective cost per kWh |
| `sensor.tneb_bill_period` | Billing period dates |
| `sensor.tneb_tariff` | Tariff code (e.g. LA1A) |
| `sensor.tneb_meter_number` | EB meter number |

**2. Webhook automation** — add `ha/automation.yaml` contents to your HA automations. Set your
`HA_WEBHOOK_URL` to `http://HA_IP:8123/api/webhook/tneb-bill-generated`. Uncomment the smart
meter comparison and reset sections, replacing `sensor.smart_energy_meter` with your entity.

## Docker

```bash
cp .env.example .env
# Edit .env with your values
docker compose up -d
```

The container binds to `0.0.0.0:8095` by default.

## Configuration (.env)

| Variable | Default | Description |
|---|---|---|
| `API_KEY` | — | Required. Callers send this in the `x-api-key` header |
| `PORT` | `8095` | Server port |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` to allow other machines |
| `CACHE_HOURS` | `12` | How long a fetched bill is reused |
| `TNEB_CONSUMER_NO` | — | Your consumer number (enables the monitor) |
| `TNEB_MOBILE` | — | Registered mobile number (enables the monitor) |
| `HA_WEBHOOK_URL` | — | HA webhook URL (enables the monitor) |
| `MONITOR_SCHEDULE` | `*/30 * 19-26 * *` | Cron schedule for the bill check |

## Notes

- Bills are kept in memory only and are lost on restart.
- A bill paid elsewhere still shows as due until the cache expires; send `refresh: true`.
- The e-Invoice endpoint has invoices available from October 2023 onwards.
- Before opening to a network without Docker, put HTTPS in front.
