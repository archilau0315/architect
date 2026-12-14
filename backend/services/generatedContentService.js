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

const KINDS = new Set([
  'program', 'plan', 'outline', 'materials', 'slides', 'site',
  'research', 'strategy', 'visual', 'page', 'review'
]);

function buildGeneratedText(kind, { total = 350, project = null, item = null } = {}) {
  const site = project?.site_analysis || '';
  const conditions = project?.design_conditions || item?.raw_input || '';
  switch (kind) {
    case 'plan':
      return buildPlanRelation({ total });
    case 'outline':
      return buildOutline({ total, site });
    case 'materials':
      return buildMaterials();
    case 'slides':
      return buildSlides();
    case 'site':
      return buildSiteLayout({ total });
    case 'research':
      return buildSiteConstraints({ site });
    case 'strategy':
      return buildNarrative({ conditions, total });
    case 'visual':
      return buildVisuals();
    case 'page':
      return buildProposalPage({ total, site });
    case 'review':
      return buildReview({ total });
    default:
      return buildAreaProgram({ total });
  }
}

module.exports = { buildGeneratedText, KINDS };
