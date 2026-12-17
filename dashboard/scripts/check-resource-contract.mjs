import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// A renderer consumes the entire record; new record fields must not require
// one-off branches. The overlay is an established, reusable visual primitive.
export function resourceContractErrors(source) {
  const file=ts.createSourceFile('Resources.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const errors=[];
  const visit=node=>{
    if(ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text==='item' && node.name.text==='details') {
      let ancestor=node.parent;
      const chained=ts.isPropertyAccessExpression(ancestor) || ts.isElementAccessExpression(ancestor);
      while(ancestor && !ts.isVariableDeclaration(ancestor) && !ts.isStatement(ancestor)) ancestor=ancestor.parent;
      if(chained || !ancestor || !ts.isVariableDeclaration(ancestor) || !ts.isIdentifier(ancestor.name) || ancestor.name.text!=='details') errors.push('Read item details only once for the generic renderer.');
    }
    if(ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text==='item' && ts.isStringLiteral(node.argumentExpression) && node.argumentExpression.text==='details') errors.push('Read item details only once for the generic renderer.');
    if(ts.isIdentifier(node) && node.text==='details') {
      const parent=node.parent;
      const declaration=ts.isVariableDeclaration(parent) && parent.name===node;
      const propertyName=ts.isPropertyAccessExpression(parent) && parent.name===node;
      const genericValue=ts.isJsxExpression(parent);
      const overlayPrimitive=ts.isPropertyAccessExpression(parent) && parent.expression===node && parent.name.text==='overlay';
      if(!declaration && !propertyName && !genericValue && !overlayPrimitive) errors.push('Resource details must use the generic structured renderer, not field-specific branches.');
    }
    ts.forEachChild(node,visit);
  };
  visit(file);
  return errors;
}

export function projectLiteralErrors(source) {
  const file=ts.createSourceFile('view.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const errors=[];
  const forbidden=['episode_01_', 'hall_tea_view_plan', '蔷薇谍影'];
  const visit=node=>{
    if((ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node)||ts.isIdentifier(node)) && forbidden.some(value=>node.text.includes(value))) errors.push('Project-specific resource identifiers must be stored in project data.');
    ts.forEachChild(node,visit);
  };
  visit(file);
  return errors;
}

export function reportContractErrors(source) {
  const file=ts.createSourceFile('view.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const errors=[];
  const genericArtifacts=new Set(['staging_draft','storyboard_draft','quality_checks','shot_batch_plan']);
  const isReviewArtifacts=node=>(ts.isPropertyAccessExpression(node) && node.name.text==='review_artifacts') || (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) && node.argumentExpression.text==='review_artifacts');
  const visit=node=>{
    if(ts.isPropertyAccessExpression(node) && isReviewArtifacts(node.expression) && !genericArtifacts.has(node.name.text)) errors.push('Project reports must be connected through resource data.');
    if(ts.isElementAccessExpression(node) && isReviewArtifacts(node.expression) && ts.isStringLiteral(node.argumentExpression) && !genericArtifacts.has(node.argumentExpression.text)) errors.push('Project reports must be connected through resource data.');
    ts.forEachChild(node,visit);
  };
  visit(file);
  return errors;
}

export function noSpecificDetailAccess(source, {allowOverlay=false, reportFields=[]}={}) {
  const file=ts.createSourceFile('component.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const errors=[];
  const visit=node=>{
    if(ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text==='details' && !(allowOverlay && node.name.text==='overlay')) errors.push('Resource details must be rendered generically.');
    if(ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text==='details') errors.push('Resource details must be rendered generically.');
    if(ts.isPropertyAccessExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text==='details' && !reportFields.includes(node.name.text)) errors.push('Resource details must be rendered generically.');
    if(ts.isElementAccessExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text==='details') errors.push('Resource details must be rendered generically.');
    if(ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer && ts.isPropertyAccessExpression(node.initializer) && node.initializer.name.text==='details') errors.push('Resource details must be rendered generically.');
    ts.forEachChild(node,visit);
  };
  visit(file);
  return errors;
}

export function detailBoundaryErrors(name,source) {
  const file=ts.createSourceFile(name,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const errors=[];
  const visit=node=>{
    if(ts.isPropertyAccessExpression(node) && node.name.text==='details') {
      let allowed=false;
      const owner=ts.isIdentifier(node.expression)?node.expression.text:'';
      const parent=node.parent;
      if(name==='Resources.tsx' && owner==='item') {
        let ancestor=parent;
        while(ancestor && !ts.isVariableDeclaration(ancestor) && !ts.isStatement(ancestor)) ancestor=ancestor.parent;
        allowed=!!ancestor && ts.isVariableDeclaration(ancestor) && ts.isIdentifier(ancestor.name) && ancestor.name.text==='details' && !ts.isPropertyAccessExpression(parent) && !ts.isElementAccessExpression(parent);
      }
      if(name==='VisualDesignWorkspace.tsx') {
        allowed=owner==='item' && ts.isPropertyAccessExpression(parent) && ['scenarios','shots','status'].includes(parent.name.text);
        if(['cameraReport','shotReport'].includes(owner) && !ts.isPropertyAccessExpression(parent) && !ts.isElementAccessExpression(parent)) allowed=true;
      }
      // Wardrobe outfit details are a domain field, not a resource record.
      if(['Characters.tsx','wardrobe-freshness.ts'].includes(name) && owner==='outfit') allowed=true;
      if(!allowed) errors.push('Resource detail records must pass through the generic renderer.');
    }
    if(ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) && node.argumentExpression.text==='details') errors.push('Resource detail records must pass through the generic renderer.');
    if(ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.name.elements.some(element=>(ts.isIdentifier(element.name) && element.name.text==='details') || (element.propertyName && (ts.isIdentifier(element.propertyName)||ts.isStringLiteral(element.propertyName)) && element.propertyName.text==='details'))) errors.push('Resource detail records must pass through the generic renderer.');
    ts.forEachChild(node,visit);
  };
  visit(file);
  return errors;
}

export function structuredContractErrors(source) {
  const file=ts.createSourceFile('fields.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const errors=[];
  const visit=node=>{
    if(ts.isBinaryExpression(node) && [ts.SyntaxKind.EqualsEqualsToken,ts.SyntaxKind.EqualsEqualsEqualsToken,ts.SyntaxKind.ExclamationEqualsToken,ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(node.operatorToken.kind)) {
      const pairs=[[node.left,node.right],[node.right,node.left]];
      if(pairs.some(([left,right])=>ts.isIdentifier(left) && left.text==='key' && ts.isStringLiteral(right))) errors.push('Structured fields must not branch on individual field names.');
    }
    if(ts.isSwitchStatement(node) && ts.isIdentifier(node.expression) && node.expression.text==='key') errors.push('Structured fields must not branch on individual field names.');
    ts.forEachChild(node,visit);
  };
  visit(file);
  return errors;
}

export function hardcodedResourceIdErrors(source) {
  const file=ts.createSourceFile('component.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const errors=[];
  const identifiers=new Set(['id','shot_id','scene_id','character_id','report_id','asset_id']);
  const isId=node=>(ts.isPropertyAccessExpression(node) && identifiers.has(node.name.text)) || (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) && identifiers.has(node.argumentExpression.text));
  const visit=node=>{
    if(ts.isBinaryExpression(node) && [ts.SyntaxKind.EqualsEqualsToken,ts.SyntaxKind.EqualsEqualsEqualsToken,ts.SyntaxKind.ExclamationEqualsToken,ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(node.operatorToken.kind)) {
      if((isId(node.left) && ts.isStringLiteral(node.right)) || (isId(node.right) && ts.isStringLiteral(node.left))) errors.push('Resource identifiers must be read from project data, not compared with a literal.');
    }
    if(ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text==='includes' && ts.isArrayLiteralExpression(node.expression.expression) && node.arguments.some(isId) && node.expression.expression.elements.some(ts.isStringLiteral)) errors.push('Resource identifiers must be read from project data, not enumerated in UI code.');
    ts.forEachChild(node,visit);
  };
  visit(file);
  return errors;
}

export function boardSourceErrors(name,source) {
  return [...(name==='Resources.tsx'?resourceContractErrors(source):[]),
    ...(name==='StructuredResourceFields.tsx'?structuredContractErrors(source):[]),
    ...noSpecificDetailAccess(source,{allowOverlay:name==='Resources.tsx',reportFields:name==='VisualDesignWorkspace.tsx'?['scenarios','shots','status']:[]}),
    ...detailBoundaryErrors(name,source),...hardcodedResourceIdErrors(source),...reportContractErrors(source),...projectLiteralErrors(source)];
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
  const names=readdirSync(path.join(root,'src','board')).filter(name=>['.tsx','.ts','.jsx','.js','.mjs'].includes(path.extname(name)));
  const problems=names.flatMap(name=>{
    const source=readFileSync(path.join(root,'src','board',name),'utf8');
    return boardSourceErrors(name,source).map(error=>`${name}: ${error}`);
  });
  if(problems.length){process.stderr.write(problems.join('\n')+'\n');process.exitCode=1;}
}
