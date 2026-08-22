/**
 * Encodes UTF-8 text as Git forge Contents API base64.
 */
export function encodeUtf8Base64(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary);
}

/**
 * Decodes Git forge Contents API base64 into UTF-8 text.
 */
export function decodeUtf8Base64(encoded: string): string {
	const normalized = encoded.replaceAll('\n', '');
	const binary = atob(normalized);
	const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
	return new TextDecoder().decode(bytes);
}
