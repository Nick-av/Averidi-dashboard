import {EXTERNAL_AVERIDI_INTEGRATION_ENABLED} from '../../contracts/integration';
import {validateDashboardJwtIssuerConfig,type DashboardJwtIssuerConfig} from '../../server/jwt-issuer-config';
/** Both a reviewed source-level unlock and explicit environment activation would be required. */
export function averidiIntegrationsActive(){return EXTERNAL_AVERIDI_INTEGRATION_ENABLED&&process.env.DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED==='true';}
export function ecosystemIdentityConfig(env:Partial<NodeJS.ProcessEnv>=process.env):DashboardJwtIssuerConfig{
 const issuer=env.DASHBOARD_ECOSYSTEM_TOKEN_ISSUER??'',audience=env.DASHBOARD_ECOSYSTEM_TOKEN_AUDIENCE??'',jwksUrl=env.DASHBOARD_ECOSYSTEM_TOKEN_JWKS_URL??'';
 if(!issuer||!audience||!jwksUrl)throw Error('INTEGRATION_NOT_CONFIGURED');
 return validateDashboardJwtIssuerConfig({issuer,audience,jwksUrl});
}
