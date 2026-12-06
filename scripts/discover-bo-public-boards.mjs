import {discoverPublicBoards} from '../business-operations/public-board-discovery.mjs';
const result=await discoverPublicBoards();console.log(JSON.stringify(result,null,2));
