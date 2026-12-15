// OpenStreetMap's licence asks for a visible credit linking to its copyright page; the Copernicus
// DEM licence asks for its notice and a no-liability sentence. The OSM credit is always on screen;
// the Copernicus notices open from the same line (a <details>, so no script is needed).

export const TERRAIN_NOTICE =
  "Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.";
export const TERRAIN_LIABILITY =
  "The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.";

export function addCredits(parent: HTMLElement): HTMLElement {
  const box = document.createElement("details");
  box.className = "credits";
  const summary = document.createElement("summary");
  summary.append("Map data © ");
  const link = document.createElement("a");
  link.href = "https://www.openstreetmap.org/copyright";
  link.textContent = "OpenStreetMap contributors";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  summary.append(link, ", ODbL · Terrain: Copernicus");
  const notice = document.createElement("p");
  notice.textContent = TERRAIN_NOTICE;
  const liability = document.createElement("p");
  liability.textContent = `${TERRAIN_LIABILITY} This game isn't endorsed by them.`;
  box.append(summary, notice, liability);
  parent.append(box);
  return box;
}
