-- Create tenants table
CREATE TABLE IF NOT EXISTS tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    domain VARCHAR(50) UNIQUE NOT NULL,
    settings JSONB NOT NULL DEFAULT '{"maxProjects": 10, "maxUsers": 100, "features": ["basic", "projects", "agents"]}',
    is_active BOOLEAN NOT NULL DEFAULT true,
    subscription_plan VARCHAR(20) NOT NULL DEFAULT 'basic',
    subscription_expires TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Create index on domain for faster lookups
CREATE INDEX IF NOT EXISTS idx_tenants_domain ON tenants(domain);

-- Create index on subscription plan
CREATE INDEX IF NOT EXISTS idx_tenants_subscription_plan ON tenants(subscription_plan);

-- Create index on active status
CREATE INDEX IF NOT EXISTS idx_tenants_is_active ON tenants(is_active);

-- Add constraints
ALTER TABLE tenants ADD CONSTRAINT chk_tenants_subscription_plan 
    CHECK (subscription_plan IN ('basic', 'pro', 'enterprise'));

-- Create updated_at trigger
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_tenants_updated_at 
    BEFORE UPDATE ON tenants 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();