'use strict';

const settings = require('../utils/settings');
const { PermissionFlagsBits } = require('discord.js');

module.exports = {
  name: 'guildMemberAdd',
  async execute(client, member) {
    await require('../features/extra').onJoin(member).catch(() => {});
    try {
      const config = settings.getConfig();
      const autorole = config.addons?.autorole;
      if (!autorole || autorole.enabled === false) return;

      const roleIds = Array.isArray(autorole.roleIds) ? autorole.roleIds : [];
      if (!roleIds.length) return;

      const me = member.guild.members.me || await member.guild.members.fetchMe();
      if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
        console.warn(`[AutoRole] Missing Manage Roles permission in guild ${member.guild.id}.`);
        return;
      }

      const assignable = [];
      for (const roleId of roleIds) {
        const role = member.guild.roles.cache.get(String(roleId));
        if (!role) {
          console.warn(`[AutoRole] Role ${roleId} was not found in guild ${member.guild.id}.`);
          continue;
        }
        if (role.id === member.guild.id || role.managed || role.position >= me.roles.highest.position) {
          console.warn(`[AutoRole] Cannot assign role ${role.name}; check the bot's role hierarchy.`);
          continue;
        }
        assignable.push(role);
      }

      if (!assignable.length) return;
      await member.roles.add(assignable, 'Configured AutoRole for new members');
      console.log(`[AutoRole] Assigned ${assignable.map(r => r.name).join(', ')} to ${member.user.tag}.`);
    } catch (error) {
      console.error(`[AutoRole] Failed for ${member?.user?.tag || 'unknown member'}:`, error);
    }
  }
};
