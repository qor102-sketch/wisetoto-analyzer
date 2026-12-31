export declare class HistoryError extends Error {
  code: string;
  status: number;
  constructor(code:string,status:number);
}
export type PublicHistory = {
  data: {schema:string;publishedAt:string;records:unknown[];counts:{total:number};[key:string]:unknown};
  snapshot:string;
};
export type HistoryPage = {offset:number;limit:number;snapshot:string|null;view?:"compact-v1";section?:"records"|"locks"};
export declare const MAX_SOURCE_BYTES:number, MAX_RESPONSE_BYTES:number, MAX_PAGE:number;
export declare function readHistory(response:Response,byteLimit?:number):Promise<PublicHistory>;
export declare function parsePage(params:URLSearchParams):HistoryPage|null;
export declare function makeHistoryResponse(history:PublicHistory,scanHealth:Record<string,unknown>|null,page:HistoryPage|null,byteLimit?:number):{body:unknown;json:string;bytes:number};
