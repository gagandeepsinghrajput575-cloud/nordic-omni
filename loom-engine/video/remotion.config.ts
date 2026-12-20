import { Config } from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);
Config.setPixelFormat('yuv420p');
// No global crf: the renderer passes --crf for the software path, and a global
// crf would silently force software encoding whenever NVENC (--video-bitrate) is on.

