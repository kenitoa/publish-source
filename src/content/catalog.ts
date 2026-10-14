import economy from '../../design/economy_parameters.json';
import research from '../../design/research_parameters.json';
import market from '../../design/market_parameters.json';
import achievements from '../../design/achievement_parameters.json';
import campaign from '../../objectives/campaign_goals.json';
import system from '../../objectives/system_goals.json';
import optional from '../../objectives/optional_goals.json';
import session from '../../objectives/session_goals.json';
import world from '../../design/ch11_world_art.json';

export const ECONOMY = economy;
export const RESEARCH = research;
export const MARKET = market;
export const ACHIEVEMENTS = achievements.achievements;
export const WORLD = world;

export interface GoalCondition {
  metric: string;
  operator: string;
  target: unknown;
  unit: string;
  scope: string;
}
export interface GoalDefinition {
  id: string;
  title: string;
  category: string;
  release: string;
  mandatoryForCampaign: boolean;
  scope: string;
  prerequisiteGoalIds: string[];
  activation: string;
  conditions: GoalCondition[];
  progressDisplay: string;
  actions: string[];
  blockedHints: string[];
  completion: string;
  reward: { cashMinor: number; items: string[]; economicEffect: unknown };
  repeatPolicy: string;
  retention: string;
  nextGoalIds: string[];
  estimatedTime: string;
  successExample: string;
}

// Build-time inputs are already structurally and numerically validated by the
// canonical document checks. Runtime save imports use a separate strict codec.
export const GOAL_CATALOG: readonly GoalDefinition[] = [
  ...campaign.goals, ...system, ...optional.goals, ...session.goals,
];
export const GOAL_BY_ID = new Map(GOAL_CATALOG.map(goal => [goal.id, goal]));
