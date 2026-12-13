// src/app/boot.js
// Derived from the EN-10.3.1 single-file build.

import { App } from './app.js';
import { buildSQL } from './data/sql.js';
import { _modelMetaCache } from './llm/providers.js';
import { newLlmCall } from './sim/simulation.js';

import './util/io.js';
import './ui/log.js';
import './ui/app.js';
import './ui/inspector.js';
import './ui/camera.js';
import './ui/layout.js';
import './ui/manual.js';
import './ui/lab.js';
import './ui/lab-matrix.js';
import './ui/experiment.js';


window.HAL_APP = App;
 window.HAL_buildSQL = buildSQL;
 window.HAL_modelMetaCache = _modelMetaCache;
 window.HAL_newLlmCall = newLlmCall;

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => App.init());
 else App.init();
