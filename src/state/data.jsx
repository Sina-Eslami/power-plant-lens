/**
 * DataProvider: loads the dataset-wide files once and shares them with every view.
 *
 * Loaded up front (small): world geometry, per-country summaries, dataset meta.
 * Loaded on demand (large): the plants of one country, via usePlants(iso3).
 * Every view reads data from here and never fetches on its own, so a new view
 * added later gets the same, already-loaded data for free.
 */
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { feature, merge, mesh } from 'topojson-client';

const DataContext = createContext(null);
const url = (file) => `${import.meta.env.BASE_URL}data/${file}`;

async function getJson(file) {
  const res = await fetch(url(file));
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return res.json();
}

export function DataProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });

  useEffect(() => {
    let cancelled = false;
    Promise.all([getJson('world.topo.json'), getJson('countries.json'), getJson('meta.json'), getJson('owid-fossil-share.json')])
      .then(([topo, countryList, meta, fossilShare]) => {
        if (cancelled) return;
        const countries = feature(topo, topo.objects.countries).features;
        const territories = feature(topo, topo.objects.territories).features;
        setState({
          status: 'ready',
          error: null,
          data: {
            meta,
            /** OWID fossil share of electricity: { years: number[], values: { ISO3: (number|null)[] } } */
            fossilShare,
            countryList, // sorted by name
            countryById: new Map(countryList.map((c) => [c.iso3, c])),
            /** Features drawn on the globe (one per map unit). */
            globeFeatures: countries,
            globeLand: merge(topo, topo.objects.countries.geometries),
            /** Geometry lookup for the country view; includes territory outlines that are not separate globe units. */
            featureById: new Map([...countries, ...territories].map((f) => [f.id, f])),
            /** Shared borders only (drawn once, not twice per neighbour pair). */
            borders: mesh(topo, topo.objects.countries, (a, b) => a !== b),
          },
        });
      })
      .catch((error) => !cancelled && setState({ status: 'error', data: null, error }));
    return () => {
      cancelled = true;
    };
  }, []);

  return <DataContext.Provider value={state}>{children}</DataContext.Provider>;
}

export function useDataState() {
  return useContext(DataContext);
}

/** Use inside components rendered only once data is ready. */
export function useData() {
  return useContext(DataContext).data;
}

const plantCache = new Map();

/**
 * Plants of one country (sorted large → small by the build script).
 * Cached per session, so switching back and forth between countries is instant.
 */
export function usePlants(iso3) {
  const { countryById } = useData();
  const country = iso3 ? countryById.get(iso3) : null;
  const hasPlants = !!country && country.plants > 0;
  const [result, setResult] = useState({ iso3: null, status: 'idle', plants: [] });

  useEffect(() => {
    if (!iso3) return setResult({ iso3, status: 'idle', plants: [] });
    if (!hasPlants) return setResult({ iso3, status: 'ready', plants: [] });
    if (plantCache.has(iso3)) return setResult({ iso3, status: 'ready', plants: plantCache.get(iso3) });
    let cancelled = false;
    setResult({ iso3, status: 'loading', plants: [] });
    getJson(`plants/${iso3}.json`)
      .then((plants) => {
        plantCache.set(iso3, plants);
        if (!cancelled) setResult({ iso3, status: 'ready', plants });
      })
      .catch((error) => !cancelled && setResult({ iso3, status: 'error', plants: [], error }));
    return () => {
      cancelled = true;
    };
  }, [iso3, hasPlants]);

  // Never return the previous country's plants while the next one loads.
  return useMemo(() => (result.iso3 === iso3 ? result : { iso3, status: 'loading', plants: [] }), [result, iso3]);
}

const owidCache = new Map();

/**
 * OWID series of one country (2000 onward, one array per column, aligned with
 * `years`), loaded on demand and cached. `data` is null when OWID has no
 * country with this ISO3 code (e.g. Kosovo, see meta.owid.wriCountriesWithoutOwid).
 */
export function useOwid(iso3) {
  const { countryById } = useData();
  const has = !!countryById.get(iso3)?.hasOwid;
  const [result, setResult] = useState({ iso3: null, status: 'idle', data: null });
  useEffect(() => {
    if (!iso3 || !has) return setResult({ iso3, status: 'ready', data: null });
    if (owidCache.has(iso3)) return setResult({ iso3, status: 'ready', data: owidCache.get(iso3) });
    let cancelled = false;
    setResult({ iso3, status: 'loading', data: null });
    getJson(`owid/${iso3}.json`)
      .then((data) => {
        owidCache.set(iso3, data);
        if (!cancelled) setResult({ iso3, status: 'ready', data });
      })
      .catch((error) => !cancelled && setResult({ iso3, status: 'error', data: null, error }));
    return () => {
      cancelled = true;
    };
  }, [iso3, has]);
  return useMemo(() => (result.iso3 === iso3 ? result : { iso3, status: 'loading', data: null }), [result, iso3]);
}

/** Value of an OWID series for one year (null if missing). */
export function owidValue(series, years, year) {
  const i = years.indexOf(year);
  return i < 0 ? null : series?.[i] ?? null;
}

/**
 * OWID series for several countries at once (e.g. main + comparison set).
 * Returns a Map iso3 → series|null, only including countries that finished loading.
 */
export function useOwidMany(isoList) {
  const { countryById } = useData();
  const key = isoList.join(',');
  const [, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const missing = isoList.filter((iso3) => countryById.get(iso3)?.hasOwid && !owidCache.has(iso3));
    Promise.all(
      missing.map((iso3) =>
        getJson(`owid/${iso3}.json`)
          .then((d) => owidCache.set(iso3, d))
          .catch(() => owidCache.set(iso3, null)),
      ),
    ).then(() => !cancelled && missing.length && setTick((t) => t + 1));
    return () => {
      cancelled = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return new Map(
    isoList
      .filter((iso3) => !countryById.get(iso3)?.hasOwid || owidCache.has(iso3))
      .map((iso3) => [iso3, owidCache.get(iso3) ?? null]),
  );
}

const renewablesCache = new Map();

const riversCache = new Map();

export function useRivers(iso3) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!iso3) return undefined;
    let active = true;
    if (!riversCache.has(iso3)) {
      riversCache.set(iso3, getJson(`rivers/${iso3}.json`).catch((error) => {
        riversCache.delete(iso3);
        throw error;
      }));
    }
    riversCache.get(iso3).then(
      (data) => { if (active) setResult({ iso3, data, status: 'ready' }); },
      () => { if (active) setResult({ iso3, data: null, status: 'error' }); },
    );
    return () => { active = false; };
  }, [iso3]);
  if (!iso3) return { data: null, status: 'idle' };
  return result?.iso3 === iso3 ? result : { data: null, status: 'loading' };
}

/**
 * Solar + wind resource layers and yield tables of one country (made by
 * scripts/renewables/build_renewables.py), loaded on demand and cached.
 */
export function useRenewables(iso3) {
  const { countryById } = useData();
  const has = !!countryById.get(iso3)?.hasRenewables;
  const [result, setResult] = useState({ iso3: null, status: 'idle', data: null });
  useEffect(() => {
    if (!iso3 || !has) return setResult({ iso3, status: 'ready', data: null });
    if (renewablesCache.has(iso3)) return setResult({ iso3, status: 'ready', data: renewablesCache.get(iso3) });
    let cancelled = false;
    setResult({ iso3, status: 'loading', data: null });
    getJson(`renewables/${iso3}.json`)
      .then((data) => {
        renewablesCache.set(iso3, data);
        if (!cancelled) setResult({ iso3, status: 'ready', data });
      })
      .catch((error) => !cancelled && setResult({ iso3, status: 'error', data: null, error }));
    return () => {
      cancelled = true;
    };
  }, [iso3, has]);
  return useMemo(() => (result.iso3 === iso3 ? result : { iso3, status: 'loading', data: null }), [result, iso3]);
}
