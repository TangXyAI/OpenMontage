import React from 'react';
import {Audio, Composition, registerRoot, staticFile, useCurrentFrame, AbsoluteFill} from 'remotion';
const Test = () => { const frame=useCurrentFrame(); const flash=[0,15,45,75,285].includes(frame); return <AbsoluteFill style={{backgroundColor:flash?'white':'black'}}><Audio src={staticFile('beeps.wav')} /></AbsoluteFill>; };
const Root = () => <Composition id="SyncTest" component={Test} width={1920} height={1080} fps={30} durationInFrames={300}/>;
registerRoot(Root);
