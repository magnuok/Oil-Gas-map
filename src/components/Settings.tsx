import DataAdmin from './DataAdmin';
import type { LayerState } from '../types';

interface Props {
  basemap: LayerState['basemap'];
  onBasemap: (b: LayerState['basemap']) => void;
  onBack: () => void;
  backLabel: string;
  onDataRefreshed: (sources: string[]) => void;
}

/** Settings: appearance, and the data snapshots (status + refresh) that used to be a tab of their own. */
export default function Settings({ basemap, onBasemap, onBack, backLabel, onDataRefreshed }: Props) {
  return (
    <>
      <div className="panel-body settings">
        <button className="back" onClick={onBack}>← {backLabel}</button>
        <h2>Settings</h2>

        <h3>Appearance</h3>
        <div className="seg full" role="group" aria-label="Theme">
          <button className={basemap === 'light' ? 'on' : ''} onClick={() => onBasemap('light')}>Paper (light)</button>
          <button className={basemap === 'dark' ? 'on' : ''} onClick={() => onBasemap('dark')}>Ink (dark)</button>
        </div>
        <p className="small muted">Map layers, satellite background and filters are under the Layers button on the map.</p>
      </div>
      <DataAdmin onRefreshed={onDataRefreshed} />
    </>
  );
}
