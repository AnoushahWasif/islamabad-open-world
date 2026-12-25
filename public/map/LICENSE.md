# Map data licences

`city.json` is derived from OpenStreetMap data, © OpenStreetMap contributors, and is made available under the Open Database License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/

It was produced by `scripts/build-map.ts` from an Overpass extract taken on 14 December 2026, whose SHA-256 is recorded in `config/osm.sha256`. Any rights in individual contents of the database are licensed under the Database Contents License: https://opendatacommons.org/licenses/dbcl/1-0/

## fillers.json

`fillers.json` holds invented buildings. They aren't OpenStreetMap data and don't describe anything real. `scripts/build-fillers.ts` places them in the gaps of `city.json`, so the file is offered under the same ODbL 1.0 licence.

## terrain.json

`terrain.json` is a 30 m height grid adapted from the Copernicus DEM GLO-30 (Copernicus WorldDEM-30), under the licence for COP-DEM-GLO-30-F (Articles 4 and 6). It was produced by `scripts/build-terrain.ts` from tile N33 E073, whose SHA-256 is recorded in `config/terrain.sha256`: cropped to the map, with buildings and trees filtered out, and resampled.

produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.

This game is not endorsed by the Copernicus programme, ESA, the European Union, DLR or Airbus. Anyone redistributing `terrain.json` must keep these notices.

The game's code is under the MIT licence (see the repository's LICENSE); this file covers the map data only.
