import { Component, input, output } from '@angular/core';

/**
 * The menu-bar message banner (P1 POLISH U1). The Toolbar renders it inside nav.menu-bar while a
 * message is shown; it floats directly under the menu bar over the top of the map, so the map area and
 * the stage keep their size, and its text wraps so the whole message is readable. The text is the single
 * role="alert" element; the 'Dismiss message' button sits beside it, never inside it, and only reports
 * the press: the Toolbar clears the message.
 */
@Component({
  selector: 'app-message-banner',
  templateUrl: './message-banner.html',
  styleUrl: './message-banner.scss',
})
export class MessageBanner {
  readonly text = input.required<string>();
  readonly dismissed = output<void>();
}
