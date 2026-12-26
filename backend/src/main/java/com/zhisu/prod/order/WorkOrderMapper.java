package com.zhisu.prod.order;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface WorkOrderMapper extends BaseMapper<WorkOrder> {

    /** 按外部标识（FID:FRowId）查询（含已逻辑删除的行），供金蝶同步复活旧行使用 */
    @Select("select * from work_order where external_id = #{externalId} order by id limit 1")
    WorkOrder selectAnyByExternalId(@Param("externalId") String externalId);

    /** 按工单号查询（含已逻辑删除的行），供金蝶同步复活旧行使用 */
    @Select("select * from work_order where order_no = #{orderNo} order by id limit 1")
    WorkOrder selectAnyByOrderNo(@Param("orderNo") String orderNo);

    /** 恢复被逻辑删除的工单行 */
    @Update("update work_order set deleted = 0 where id = #{id}")
    int restoreById(@Param("id") Long id);

    /** 物理删除非注塑车间（工段名称不含注塑）的金蝶工单，只保留注塑工单 */
    @Delete("delete from work_order where source = 'KINGDEE' and (workshop is null or workshop not like '%注塑%')")
    int hardDeleteNonInjection();
}