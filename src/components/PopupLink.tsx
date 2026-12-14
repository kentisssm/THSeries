import { createContext, useContext } from 'react'
import { Link, useLocation, type LinkProps, type Location } from 'react-router-dom'

/** Kept in the history entry of a post, artist or event that is open in a pop-up. */
interface PopupState {
  /** The page behind it. */
  background: Location
  /** How many history steps closing it has to undo. */
  depth: number
}

export const popupOf = (location: Location) =>
  (location.state as Partial<PopupState> | null)?.background ? (location.state as PopupState) : null

/** Closes the pop-up this is in. Null on an ordinary page. */
export const PopupCloseContext = createContext<(() => void) | null>(null)
export const usePopupClose = () => useContext(PopupCloseContext)

/**
 * A link to a post, artist or event that opens over the current page. The address still changes, so it can be
 * shared, Back closes it, and opening the address itself (or in a new tab) shows the ordinary page.
 */
export function PopupLink(props: Omit<LinkProps, 'state'>) {
  const location = useLocation()
  const popup = popupOf(location)
  const state: PopupState = { background: popup?.background ?? location, depth: (popup?.depth ?? 0) + 1 }
  return <Link {...props} state={state} />
}
