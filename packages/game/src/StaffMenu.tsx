import { formatMoney, type StaffRatings, type StaffRole, type StaffStatus } from '@reserve/sim';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react';

import type { ArtCatalog } from './artCatalog';
import { peoplePickSource } from './peopleArt';
import { cosmeticPeopleLookIndex } from './peopleVisuals';
import {
  clampedHoverCardLeft,
  daysLeftUrgent,
  personInitials,
  reconcileStaffCandidateSelection,
  selectionToggles,
  staffArrivalText,
  staffPortraitSpriteArea,
  staffStatBars,
  STAFF_RARITY_COLOURS,
  STAFF_RARITY_LABELS,
  type StaffCandidateSelection,
  type StaffMenuCandidate,
  type StaffMenuPool,
  type StaffMenuSlot,
} from './staffMenuModel';
import { formatStaffRole, formatStaffStatus } from './staffText';

interface HiredStaffView {
  id: string;
  name: string;
  role: StaffRole;
  status: StaffStatus;
  fired: boolean;
  rarity: keyof typeof STAFF_RARITY_LABELS;
  ratings: StaffRatings;
  look: number;
}

interface StaffMenuProps {
  staff: readonly HiredStaffView[];
  staffPool: StaffMenuPool;
  catalog: ArtCatalog | null;
  hireCandidate: (role: StaffRole, candidateId: string) => void;
  passCandidate: (candidateId: string) => void;
  fireStaff: (staffId: string) => void;
}

const portraitCellCache = new Map<string, string>();

/** Copy one runtime-selected cell, exactly as the renderer does for pixi textures. */
function portraitCellDataUrl(
  sheetKey: string,
  sheet: HTMLImageElement,
  cellPx: number,
  xPx: number,
  yPx: number,
): string | null {
  const key = `${sheetKey}:${cellPx}:${xPx},${yPx}`;
  const cached = portraitCellCache.get(key);
  if (cached !== undefined) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = cellPx;
  canvas.height = cellPx;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.drawImage(sheet, xPx, yPx, cellPx, cellPx, 0, 0, cellPx, cellPx);
  const url = canvas.toDataURL('image/png');
  portraitCellCache.set(key, url);
  return url;
}

function spriteStyle(
  catalog: ArtCatalog | null,
  role: StaffRole,
  look: number,
  sizePx: number,
): CSSProperties | null {
  const sheets = catalog?.peopleSheets ?? null;
  const picks = catalog?.peoplePicks ?? null;
  if (sheets === null || picks === null) return null;
  const options = picks.roles[role];
  const index = cosmeticPeopleLookIndex(look, options.length);
  if (index === null) return null;
  const pick = options[index];
  if (pick === undefined) return null;
  // Staff picks are people.png cells in practice, but a pixel pick resolves
  // the same way — nothing breaks if a role ever carries one.
  const source = peoplePickSource(picks, pick);
  const sheet = sheets[source.sheet] ?? null;
  if (sheet === null) return null;
  const area = staffPortraitSpriteArea(sizePx);
  const cellUrl = portraitCellDataUrl(source.sheet, sheet, picks.cellPx, source.xPx, source.yPx);
  if (cellUrl === null) return null;
  return {
    backgroundImage: `url(${cellUrl})`,
    backgroundPosition: `${area.insetPx}px ${area.insetPx}px`,
    backgroundSize: `${area.contentPx}px ${area.contentPx}px`,
    imageRendering: 'pixelated',
  };
}

function statNumbers(ratings: StaffRatings): string {
  return Object.entries(ratings)
    .map(([stat, rating]) => `${stat} ${rating}`)
    .join(', ');
}

function HoverCard({ candidate }: { candidate: StaffMenuCandidate }) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (card === null) return;
    const anchor = card.parentElement?.getBoundingClientRect();
    const rect = card.getBoundingClientRect();
    if (anchor === undefined) return;
    const desiredLeft = anchor.left - rect.width - 8;
    const left = clampedHoverCardLeft(desiredLeft, rect.width, window.innerWidth);
    const maximumTop = Math.max(8, window.innerHeight - rect.height - 8);
    const top = Math.min(Math.max(8, anchor.top), maximumTop);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }, [candidate.id]);

  return (
    <div className="candidate-hover-card" ref={cardRef} role="tooltip">
      <strong>{candidate.name}</strong>
      <p>
        {STAFF_RARITY_LABELS[candidate.rarity]} {formatStaffRole(candidate.role)}
      </p>
      {staffStatBars(candidate.role, candidate.ratings).map((stat) => (
        <div className="candidate-stat" key={stat.key}>
          <div className="candidate-stat-heading">
            <span>{stat.label}</span>
            <span>{stat.value} / 100</span>
          </div>
          <div className="candidate-stat-track" aria-hidden="true">
            <div className="candidate-stat-fill" style={{ width: `${stat.value}%` }} />
          </div>
          <small>{stat.description}</small>
        </div>
      ))}
      <p>
        {`${formatMoney(candidate.dailyWagePence)}/day · ${candidate.daysUntilLeave} days left`}
      </p>
    </div>
  );
}

function PersonSprite({
  catalog,
  role,
  look,
  rarity,
  name,
  sizePx,
}: {
  catalog: ArtCatalog | null;
  role: StaffRole;
  look: number;
  rarity: keyof typeof STAFF_RARITY_LABELS;
  name: string;
  sizePx: number;
}) {
  const art = spriteStyle(catalog, role, look, sizePx);
  return (
    <span
      aria-hidden="true"
      className={`person-portrait ${art === null ? 'portrait-fallback' : ''}`}
      style={{
        ...(art ?? { background: STAFF_RARITY_COLOURS[rarity] }),
        width: `${sizePx}px`,
        height: `${sizePx}px`,
      }}
    >
      {art === null ? personInitials(name) : ''}
    </span>
  );
}

export function StaffMenu(props: StaffMenuProps) {
  const [selection, setSelection] = useState<StaffCandidateSelection | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelection((current) => reconcileStaffCandidateSelection(current, props.staffPool));
    setHoveredId((current) => {
      if (current === null) return null;
      return ['teller', 'loan-officer'].some((role) =>
        props.staffPool[role as StaffRole].some((slot) => slot.candidate?.id === current),
      )
        ? current
        : null;
    });
  }, [props.staffPool]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current?.contains(event.target as Node) !== true) {
        setSelection(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const choose = (slot: StaffMenuSlot, candidate: StaffMenuCandidate): void => {
    setSelection((current) =>
      selectionToggles(current, {
        role: candidate.role,
        slotIndex: slot.slotIndex,
        candidateId: candidate.id,
      }),
    );
  };

  const stopPanelClick = (event: ReactMouseEvent): void => {
    if (
      event.target instanceof Element &&
      event.target.closest('.candidate-portrait-button, .candidate-actions') === null
    ) {
      setSelection(null);
    }
  };

  return (
    <div className="staff-menu" ref={rootRef} onClick={stopPanelClick}>
      {(['teller', 'loan-officer'] as const).map((role) => (
        <section className="candidate-section" key={role} aria-label={`${formatStaffRole(role)}s`}>
          <strong>{formatStaffRole(role)}s</strong>
          <div className="candidate-portraits">
            {props.staffPool[role].map((slot) => {
              const candidate = slot.candidate;
              if (candidate === null) {
                return (
                  <div className="candidate-slot empty" key={slot.slotIndex}>
                    <span className="candidate-empty-box">Empty</span>
                    <small>{staffArrivalText(slot.daysUntilRefill ?? 0)}</small>
                  </div>
                );
              }
              const selected = selection?.candidateId === candidate.id;
              const urgent = daysLeftUrgent(candidate.daysUntilLeave);
              return (
                <div className="candidate-slot" key={slot.slotIndex}>
                  <button
                    aria-label={`Select ${candidate.name}, ${STAFF_RARITY_LABELS[candidate.rarity]} ${formatStaffRole(candidate.role)}`}
                    aria-pressed={selected}
                    className={`candidate-portrait-button ${selected ? 'selected' : ''}`}
                    style={{ borderColor: STAFF_RARITY_COLOURS[candidate.rarity] }}
                    type="button"
                    onBlur={() =>
                      setHoveredId((current) => (current === candidate.id ? null : current))
                    }
                    onClick={() => choose(slot, candidate)}
                    onFocus={() => setHoveredId(candidate.id)}
                    onMouseEnter={() => setHoveredId(candidate.id)}
                    onMouseLeave={() =>
                      setHoveredId((current) => (current === candidate.id ? null : current))
                    }
                  >
                    <PersonSprite
                      catalog={props.catalog}
                      look={candidate.look}
                      name={candidate.name}
                      rarity={candidate.rarity}
                      role={role}
                      sizePx={76}
                    />
                  </button>
                  {hoveredId === candidate.id ? <HoverCard candidate={candidate} /> : null}
                  <small className={urgent ? 'days-left urgent' : 'days-left'}>
                    {candidate.daysUntilLeave} days left
                  </small>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <div className="candidate-actions">
        <button
          disabled={selection === null}
          type="button"
          onClick={() => {
            if (selection === null) return;
            props.hireCandidate(selection.role, selection.candidateId);
            setSelection(null);
          }}
        >
          Hire
        </button>
        <button
          disabled={selection === null}
          type="button"
          onClick={() => {
            if (selection === null) return;
            props.passCandidate(selection.candidateId);
            setSelection(null);
          }}
        >
          Pass
        </button>
      </div>

      <section aria-label="Hired staff" className="hired-staff-section">
        <strong>Hired staff</strong>
        {props.staff.length === 0 ? (
          <p>No staff hired.</p>
        ) : (
          <ul className="hired-staff-list">
            {props.staff.map((staff) => (
              <li key={staff.id}>
                <PersonSprite
                  catalog={props.catalog}
                  look={staff.look}
                  name={staff.name}
                  rarity={staff.rarity}
                  role={staff.role}
                  sizePx={36}
                />
                <span className="hired-staff-text">
                  {`${staff.name} — ${formatStaffRole(staff.role)} — ${STAFF_RARITY_LABELS[staff.rarity]} — ${statNumbers(staff.ratings)} — ${formatStaffStatus(staff.status, staff.role)}`}
                </span>
                {!staff.fired && (
                  <button type="button" onClick={() => props.fireStaff(staff.id)}>
                    Fire
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
