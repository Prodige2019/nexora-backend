// utils/projectData.js — Charge les données d'un projet depuis la base (la logique est dans nexoraCore).
const { db } = require('../db');
const C = require('../shared/nexoraCore');

const loadProject = (projectId) => C.loadProjectFrom(db.data, projectId);
module.exports = { loadProject, summarize: C.summarize };
