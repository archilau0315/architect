/**
 * 按任务类型生成确定性文本
 */
const { buildAreaProgram } = require('./areaProgramService');
const { buildPlanRelation } = require('./planRelationService');
const { buildOutline } = require('./outlineService');
const { buildMaterials } = require('./materialService');
const { buildSlides } = require('./slidesService');
const { buildSiteLayout } = require('./siteLayoutService');
const { buildSiteConstraints, buildNarrative, buildVisuals, buildReview } = require('./contentService');
const { buildProposalPage } = require('./proposalPageService');
const { buildDrawingsText } = require('./drawingService');
const { buildBudget } = require('./budgetService');
const { buildStoryboard } = require('./storyboardService');

const KINDS = new Set([
  'program', 'plan', 'outline', 'materials', 'slides', 'site', 'drawings',
  'research', 'strategy', 'visual', 'page', 'review', 'budget', 'storyboard'
]);

function buildGeneratedText(kind, { total = 350, project = null, item = null, params = {} } = {}) {
  const site = project?.site_analysis || '';
  const conditions = project?.design_conditions || item?.raw_input || '';
  const opts = {
    bedrooms: params.bedrooms,
    bathrooms: params.bathrooms,
    cars: params.cars,
    floors: params.floors
  };
  switch (kind) {
    case 'plan':
      return buildPlanRelation({ total, ...opts });
    case 'outline':
      return buildOutline({ total, site, params });
    case 'materials':
      return buildMaterials();
    case 'slides':
      return buildSlides();
    case 'site':
      return buildSiteLayout({
        total,
        ...opts,
        lotW: params.lotW,
        lotH: params.lotH,
        siteArea: params.siteArea,
        levelDrop: params.levelDrop,
        datum: params.datum,
        setbacks: params.setbacks
      });
    case 'research':
      return buildSiteConstraints({ site });
    case 'strategy':
      return buildNarrative({ conditions, total, params });
    case 'visual':
      return buildVisuals();
    case 'drawings':
      return buildDrawingsText({ total, params, projectId: project?.id || null });
    case 'page':
      return buildProposalPage({ total, site, params });
    case 'review':
      return buildReview({ total, params });
    case 'budget':
      return buildBudget({ total, params, projectId: project?.id || null });
    case 'storyboard':
      return buildStoryboard({ params, total });
    default:
      return buildAreaProgram({ total, ...opts });
  }
}

module.exports = { buildGeneratedText, KINDS };
