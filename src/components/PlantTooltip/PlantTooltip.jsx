/**
 * Plant details on demand, shared by every plant view (map, scatter, table),
 * so a plant is described identically wherever it is hovered.
 * Shows provenance (Reported / Estimated 2017 generation) and flags
 * impossible capacity factors (outside 0–100%) instead of hiding them.
 */
import Tooltip, { TooltipRow } from '../Tooltip/Tooltip.jsx';
import { FUEL_BY_KEY } from '../../data/fuel.js';
import { capacityFactor, generation2017, plantAge, REFERENCE_YEAR } from '../../data/derive.js';
import { formatInt, formatMw, formatPct } from '../../lib/format.js';

export default function PlantTooltip({ plant, x, y, inBasket }) {
  const group = FUEL_BY_KEY.get(plant.group);
  const gen = generation2017(plant);
  const cf = capacityFactor(plant);
  const age = plantAge(plant);
  return (
    <Tooltip x={x} y={y}>
      <div className="tooltip-title">{plant.name}</div>
      <TooltipRow label="Fuel">
        <span className="swatch" style={{ background: group.color }} />
        {group.label}
        {plant.fuel !== group.label && <span className="muted"> ({plant.fuel})</span>}
      </TooltipRow>
      {plant.alt && <TooltipRow label="Other fuels">{plant.alt.join(', ')}</TooltipRow>}
      <TooltipRow label="Capacity">{formatMw(plant.mw)}</TooltipRow>
      <TooltipRow label="Commissioned" muted={plant.year == null}>
        {plant.year == null ? 'unknown' : `${plant.year}${plant.yearWeighted ? ' (avg. of units)' : ''}`}
        {age != null && <span className="muted"> · {age >= 0 ? `${age} yr in ${REFERENCE_YEAR}` : `after ${REFERENCE_YEAR}`}</span>}
      </TooltipRow>
      <TooltipRow label="Owner" muted={!plant.owner}>{plant.owner ?? 'unknown'}</TooltipRow>
      <TooltipRow label={`Generation ${REFERENCE_YEAR}`} muted={gen.gwh == null}>
        {gen.gwh == null ? 'no data' : `${formatInt(gen.gwh)} GWh`}
        {gen.source && <span className={`badge is-${gen.source}`}>{gen.source === 'reported' ? 'Reported' : 'Estimated'}</span>}
      </TooltipRow>
      <TooltipRow label="Capacity factor" muted={!cf}>
        {cf ? formatPct(cf.value) : 'no data'}
        {cf?.outOfRange && <span className="badge is-warning" title="A capacity factor must lie between 0% and 100%">⚠ outside 0–100%</span>}
      </TooltipRow>
      {cf?.outOfRange && <div className="tooltip-note">Impossible value: likely a reporting error in the source (shown as recorded).</div>}
      <div className="tooltip-note">{inBasket ? 'In the phase-out basket · click to remove' : 'Click to add to the phase-out basket'}</div>
    </Tooltip>
  );
}
