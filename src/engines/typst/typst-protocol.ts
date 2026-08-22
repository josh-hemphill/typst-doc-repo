export type TypstEngineStatus = 'idle' | 'loading' | 'ready' | 'error' | 'unavailable';

export type TypstCompileFormat = 'svg' | 'pdf';

export interface TypstInitRequest {
	id: number;
	type: 'init';
}

export interface TypstCompileRequest {
	id: number;
	type: 'compile';
	mainContent: string;
	format: TypstCompileFormat;
}

export type TypstWorkerRequest = TypstInitRequest | TypstCompileRequest;

export interface TypstReadyResponse {
	id: number;
	type: 'ready';
}

export interface TypstSvgResponse {
	id: number;
	type: 'svg';
	svg: string;
}

export interface TypstPdfResponse {
	id: number;
	type: 'pdf';
	pdf: ArrayBuffer;
}

export interface TypstErrorResponse {
	id: number;
	type: 'error';
	message: string;
}

export type TypstWorkerResponse
	= | TypstReadyResponse
		| TypstSvgResponse
		| TypstPdfResponse
		| TypstErrorResponse;
