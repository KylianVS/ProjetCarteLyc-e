# Indoor navigation app

## Run

```bash
npm install
npm start
```

Open `http://localhost:3000`.

## Optional `.env`

You can define a fixed departure node:

```env
NODE_DEPART=sdc10
```

You can also use a fully-qualified ref:

```env
NODE_DEPART=rdc:sdc10
```

Behavior:

- if `NODE_DEPART` is present and resolves to a node id, the app fixes the starting point
- in that mode, the sidebar only shows destination selection
- the user can choose the destination from the list or by clicking a destination on the map
- destination selection automatically computes the path
- if `NODE_DEPART` is absent, the original free-start UI remains active

## Files loaded by the app

- `public/data/salles.with-usage.json`
- `public/data/rdc.svg`
- `public/data/etage.svg`

## Current behavior

- Destination nodes come from `rooms[].navigationNode`
- Manual routing nodes come from `navigationNodes[]`
- The app uses Dijkstra's algorithm to compute the shortest path
- The path is drawn on the map overlay

## Important limitation

Routing quality depends on your graph quality.
For realistic corridor routing, add:

- `navigationNodes` at intersections
- explicit `links` between nodes

## Optional explicit graph schema

```json
{
  "floors": {
    "rdc": {
      "links": [
        { "from": "sdc10", "to": "nav_rdc_1", "bidirectional": true },
        { "from": "nav_rdc_1", "to": "nav_rdc_2", "bidirectional": true }
      ]
    }
  },
  "globalLinks": [
    { "from": "rdc:escalier", "to": "etage:escalier4", "bidirectional": true }
  ]
}
```
