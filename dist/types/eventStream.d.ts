import type { EventStreamTransport } from './core/index';
/** React Native's fetch cannot read a body as it arrives, but its XMLHttpRequest reports progress with the text so
 * far, so the event stream is read through that. Resolves when the stream ends; rejects on a transport failure. */
export declare const xhrEventStream: EventStreamTransport;
