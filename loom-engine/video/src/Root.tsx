import React from 'react';
import { Composition } from 'remotion';
import { ScalixMasterLoom } from './scenes/MasterScenes';
import { ScalixMasterLoomV2 } from './scenes/MasterV2';
import { ScalixMasterLoomV3 } from './scenes/MasterV3';
import { MasterVideoProps, MasterVideoPropsSchema } from './types';
import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from './theme';
import pilotProspect from '../public/prospect/heide-aps/prospect_bundle.json';
import defaultTimeline from '../public/timeline_words.json';

const defaultProps: MasterVideoProps = {
  themeName: 'dark_architectural',
  masterVideoFile: 'video/Scalix_Elite_Master_Edited.mp4',
  ambientBedFile: 'audio/calm_documentary_bed.wav',
  ambientVolumeDb: -24,
  enableSfx: true,
  showSubtitles: false,
  prospectBaseDir: 'prospect/heide-aps',
  prospect: pilotProspect as MasterVideoProps['prospect'],
  timeline: defaultTimeline as MasterVideoProps['timeline'],
  appScreenshots: {
    inbox: 'app-ui/inbox.png',
    receptionistToggle: 'app-ui/receptionist_toggle.png',
    draftQuoteVat: 'app-ui/draft_quote_vat.png',
    gbpUpload: 'app-ui/gbp_upload.png',
    aiAssistant: 'app-ui/ai_assistant.png',
  },
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ScalixMasterLoomV3"
        component={ScalixMasterLoomV3}
        schema={MasterVideoPropsSchema}
        defaultProps={defaultProps}
        fps={VIDEO_FPS}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
        calculateMetadata={async ({ props }) => {
          const durationInFrames = Math.max(
            30,
            Math.ceil((props.timeline?.durationSec || 290.17) * VIDEO_FPS),
          );
          return {
            durationInFrames,
            fps: VIDEO_FPS,
            width: VIDEO_WIDTH,
            height: VIDEO_HEIGHT,
          };
        }}
      />
      <Composition
        id="ScalixMasterLoomV2"
        component={ScalixMasterLoomV2}
        schema={MasterVideoPropsSchema}
        defaultProps={defaultProps}
        fps={VIDEO_FPS}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
        calculateMetadata={async ({ props }) => {
          const durationInFrames = Math.max(
            30,
            Math.ceil((props.timeline?.durationSec || 290.17) * VIDEO_FPS),
          );
          return {
            durationInFrames,
            fps: VIDEO_FPS,
            width: VIDEO_WIDTH,
            height: VIDEO_HEIGHT,
          };
        }}
      />
      <Composition
        id="ScalixMasterLoom"
        component={ScalixMasterLoom}
        schema={MasterVideoPropsSchema}
        defaultProps={defaultProps}
        fps={VIDEO_FPS}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
        calculateMetadata={async ({ props }) => {
          const durationInFrames = Math.max(
            30,
            Math.ceil((props.timeline?.durationSec || 290.17) * VIDEO_FPS),
          );
          return {
            durationInFrames,
            fps: VIDEO_FPS,
            width: VIDEO_WIDTH,
            height: VIDEO_HEIGHT,
          };
        }}
      />
    </>
  );
};
