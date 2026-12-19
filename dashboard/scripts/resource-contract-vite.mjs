import { boardSourceErrors } from './check-resource-contract.mjs';

/** @param {string} boardPath @returns {import('vite').Plugin} */
export function resourceContractPlugin(boardPath) {
  const root=boardPath.replaceAll('\\','/');
  return {
    name:'resource-data-contract',
    enforce:'pre',
    transform(source,id) {
      const normalized=id.replaceAll('\\','/').split('?')[0];
      if(!normalized.startsWith(root) || !['.tsx','.ts','.jsx','.js','.mjs'].some(ext=>normalized.endsWith(ext)))return;
      const name=normalized.slice(normalized.lastIndexOf('/')+1);
      const errors=boardSourceErrors(name,source);
      if(errors.length)this.error(errors.join('\n'));
    },
  };
}
