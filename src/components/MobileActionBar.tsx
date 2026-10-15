type MobileActionBarProps = {
  primary: string;
  secondary?: string;
  onPrimary?: () => void;
  onSecondary?: () => void;
};

export function MobileActionBar({ primary, secondary, onPrimary, onSecondary }: MobileActionBarProps) {
  return (
    <div className="mobile-action-bar">
      {secondary ? <button className="button secondary" onClick={onSecondary}>{secondary}</button> : null}
      <button className="button primary" onClick={onPrimary}>{primary}</button>
    </div>
  );
}
